# 🪟 LEMail Windows Server 배포 및 설치 가이드

본 문서는 Windows Server 2019 / 2022 및 Windows 10/11 환경에서 **사전 빌드/난독화된 배포 패키지 파일(`lemail_vX.Y.Z_*.zip`)**을 기반으로 LEMail을 설치하고, **NSSM(Non-Sucking Service Manager)**을 통해 Windows 서비스로 등록하여 무중단 운영 환경을 구축하는 방법을 안내합니다.

> [!NOTE]
> Docker Desktop 또는 Docker Engine 기반으로 설치하고자 하시는 경우 [Docker 설치 가이드](docker-install.md)를 참조하십시오.

---

## 📌 구성 아키텍처 개요

* **웹 프록시 & SSL**: Nginx for Windows (HTTPS: 443, HTTP: 80 ➔ 443 리다이렉트)
* **메일 프로토콜**: Inbound ESMTP (25/2525), IMAP (1143/1993, STARTTLS/TLS), Haraka MTA (2526)
* **데이터베이스**: MySQL 8.0 for Windows (utf8mb4 인코딩)
* **캐시 & 작업 큐**: Memurai (Redis 7 호환 엔진, `requirepass` 인증 필수)
* **보안 백신**: ClamAV for Windows (`clamd`, TCP: 3310 첨부파일 실시간 검사)
* **프로세스 관리**: PM2 프로세스 매니저 또는 NSSM (9대 핵심 서비스: Core API, Webmail, Admin Console, Mobile PWA, Platform Console, Desk PWA, Drive PWA, IMAP v2 Rust 네이티브, Haraka 및 Nginx/ClamAV 백그라운드 상시화)

---

## 1. 사전 필수 소프트웨어 설치

### 1.1 Node.js 20 LTS & Yarn & PM2 & NSSM
1. **Node.js 20.x LTS (x64)**: [공식 다운로드](https://nodejs.org/)에서 Windows Installer(.msi) 설치.
2. **Yarn 및 PM2 패키지 매니저**: PowerShell(관리자 권한)에서 실행:
   ```powershell
   npm install -g yarn pm2
   ```
3. **NSSM (Service Manager)**: [NSSM 공식 사이트](https://nssm.cc/)에서 다운로드 후 `win64\nssm.exe`를 `C:\Windows\System32\`에 복사합니다. (NSSM 서비스 등록 방식 사용 시 필요)

### 1.2 MySQL 8.0 for Windows
* [MySQL Installer](https://dev.mysql.com/downloads/installer/)를 통해 **Server Only** 모드로 설치.
* 기본 포트 `3306` (또는 지정 포트 `3300`), Character Set: `utf8mb4` 지정.
* Windows 서비스(`MySQL80`) 자동 시작 등록.

### 1.3 Redis 호환 엔진 (Memurai for Windows)
* [Memurai 공식 사이트](https://www.memurai.com/)에서 설치 파일 다운로드 후 설치합니다. (Windows 서비스로 자동 등록됨)
* 포트: 기본 `6379`.

### 1.4 ClamAV for Windows (안티바이러스 데몬)
1. [ClamAV 공식 다운로드](https://www.clamav.net/downloads)에서 Windows 64비트 버전을 다운로드하여 `C:\Program Files\ClamAV`에 압축 해제하거나 설치합니다.
2. `conf_examples` 폴더에서 `freshclam.conf.sample`, `clamd.conf.sample`을 상위 디렉터리로 복사하고 확장자의 `.sample`을 제거합니다.
3. `freshclam.conf`와 `clamd.conf`를 메모장으로 열고 최상단의 `Example` 줄을 `#Example`로 주석 처리합니다.
4. 바이러스 시그니처 최신 업데이트 실행:
   ```powershell
   cd "C:\Program Files\ClamAV"
   .\freshclam.exe
   ```

### 1.5 Nginx for Windows (웹 리버스 프록시)
* [Nginx 공식 다운로드](http://nginx.org/en/download.html)에서 Windows 안정화 버전(.zip)을 다운로드하여 `C:\nginx`에 압축 해제합니다.

---

## 2. ClamAV TCP 데몬 구성 및 서비스 등록

수신 메일의 첨부파일 바이러스 검사를 위해 ClamAV TCP 데몬(`3310`)을 상시 구동합니다.

### 2.1 `clamd.conf` 설정
`C:\Program Files\ClamAV\clamd.conf` 파일을 열고 다음 설정을 활성화합니다:
```ini
# 로컬 TCP 통신 포트 활성화
TCPSocket 3310
TCPAddr 127.0.0.1
MaxConnectionQueueLength 30
StreamMaxLength 50M
```

### 2.2 ClamAV Windows 서비스 등록 (NSSM)
```powershell
nssm install ClamAV-Daemon "C:\Program Files\ClamAV\clamd.exe" "--config-file=C:\Program Files\ClamAV\clamd.conf"
nssm set ClamAV-Daemon AppDirectory "C:\Program Files\ClamAV"
nssm set ClamAV-Daemon Description "LEMail ClamAV Antivirus Daemon Service"
nssm set ClamAV-Daemon Start SERVICE_AUTO_START
nssm start ClamAV-Daemon
```

---

## 3. Redis (Memurai) 비밀번호 및 큐 지속성 구성

인바운드 메일 비동기 큐와 세션 캐시 보호를 위해 인증 비밀번호(`requirepass`) 및 지속성을 설정합니다.

### 3.1 `memurai.conf` 설정
`C:\Program Files\Memurai\memurai.conf` 파일을 메모장(관리자 권한)으로 엽니다:
```ini
bind 127.0.0.1
port 6379

# [필수 1] Redis 비밀번호 설정
requirepass SuperSecureRedisPass123!

# [필수 2] AOF 지속성 활성화
appendonly yes
appendfsync everysec

# [필수 3] 큐 유실 방지 메모리 정책
maxmemory 2gb
maxmemory-policy noeviction
```

### 3.2 서비스 재시작 및 인증 확인
```powershell
Restart-Service Memurai

# 패스워드 인증 테스트
& "C:\Program Files\Memurai\memurai-cli.exe" -a "SuperSecureRedisPass123!" ping
# 결과: PONG
```

---

## 4. MySQL 데이터베이스 및 계정 생성

MySQL Command Line Client를 관리자 권한으로 실행합니다:
```sql
CREATE DATABASE IF NOT EXISTS `lemaildb` CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;
CREATE USER IF NOT EXISTS 'lemail'@'localhost' IDENTIFIED BY 'StrongDbPassword123!';
CREATE USER IF NOT EXISTS 'lemail'@'127.0.0.1' IDENTIFIED BY 'StrongDbPassword123!';
GRANT ALL PRIVILEGES ON `lemaildb`.* TO 'lemail'@'localhost';
GRANT ALL PRIVILEGES ON `lemaildb`.* TO 'lemail'@'127.0.0.1';
FLUSH PRIVILEGES;
EXIT;
```

---

## 5. 배포 파일(ZIP) 압축 해제 및 초기 구성

> [!IMPORTANT]
> 본 가이드는 소스코드 빌드가 아닌 **공식 배포 패키지 파일(`lemail_vX.Y.Z_YYYYMMDD_obfuscated.zip`)**을 기준으로 설치합니다. 소스코드 컴파일(`yarn build`)을 별도로 수행할 필요가 없습니다.

### 5.1 배포 파일 압축 해제
1. 배포 경로 `C:\LEMail` 디렉터리를 생성합니다.
2. 배포 패키지 ZIP 파일을 `C:\LEMail`에 압축 해제합니다.
3. 런타임 저장 디렉터리를 생성합니다:
   ```powershell
   mkdir C:\LEMail\mail-spool, C:\LEMail\mail-archive, C:\LEMail\mail-attachments, C:\LEMail\license, C:\LEMail\ssl
   ```

### 5.2 운영 의존성 모듈 설치
PowerShell에서 실행합니다:
```powershell
cd C:\LEMail
yarn install --production --frozen-lockfile
```

### 5.3 환경 변수 설정 (`C:\LEMail\.env`)
`C:\LEMail\.env.example`을 복사하여 `C:\LEMail\.env`를 생성합니다:
```powershell
copy .env.example .env
notepad .env
```

```ini
# ==========================================
# LEMail Production Environment Configuration
# ==========================================
# ※ API Core(9200), Webmail(9000), Console(9100), Mobile PWA(9300), Platform Console(9400), Desk PWA(9500), Drive PWA(9600) 포트는 ecosystem.config.js 에서 각 서비스별로 설정됩니다.
NODE_ENV=production

# 1. Database
DB_HOST=127.0.0.1
DB_PORT=3306
DB_USERNAME=lemail
DB_PASSWORD=StrongDbPassword123!
DB_DATABASE=lemaildb
DB_POOL_SIZE=30

# 2. Redis (Memurai requirepass)
REDIS_HOST=127.0.0.1
REDIS_PORT=6379
REDIS_PASSWORD=SuperSecureRedisPass123!

# 3. ClamAV Antivirus
CLAMAV_HOST=127.0.0.1
CLAMAV_PORT=3310
CLAMAV_ENABLED=true
CLAMAV_TIMEOUT_MS=3000

# 4. Mail Service TLS Certificates
IMAP_PORT=1143
IMAPS_PORT=1993
IMAP_STARTTLS=true
MAIL_TLS_CERT=C:/LEMail/ssl/fullchain.pem
MAIL_TLS_KEY=C:/LEMail/ssl/privkey.pem

# 5. Security & Master Encryption Key
JWT_SECRET=c28f09d84ef478c9320b9e81d714b901a8f9024cba81001928374655
APP_ENCRYPTION_KEY=e83a710bc82491a039d84e9021fa4b7c12093847561a0293847561a029384756

# 6. Default Administrator
DEFAULT_ADMIN_EMAIL=admin@yourdomain.com
DEFAULT_ADMIN_PASSWORD=AdminStrongPass123!
DEFAULT_ADMIN_NAME=시스템관리자

# 7. 디스크 저장소 경로 (마이크로서비스 공통 중앙 절대경로 필수 지정)
MAIL_SPOOL_DIR=C:/LEMail/mail-spool
MAIL_ARCHIVE_DIR=C:/LEMail/mail-archive
MAIL_ATTACHMENT_DIR=C:/LEMail/mail-attachments
LICENSE_FILE_PATH=C:/LEMail/license/lemail-license.lic
```

### 5.4 데이터베이스 스키마 및 초기 시드 (자동 초기화)
Rust 기반 `lemail-api.exe`는 기동 시 MySQL 스키마 동기화 및 초기 관리자 계정·기본 도메인 시딩을 **자동으로 수행**합니다. 별도의 수동 스크립트 실행 없이 아래 PM2 또는 NSSM 서비스 기동 시 자동 초기화됩니다.

---

## 6. 웹 SSL 및 메일 TLS 인증서 배치

공인 인증서(`fullchain.pem`, `privkey.pem`)를 `C:\LEMail\ssl\` 디렉터리에 배치합니다:
* **웹메일 (Nginx)**: `C:/nginx/conf/ssl/fullchain.pem`, `privkey.pem`
* **메일 SSL/TLS (IMAP / SMTP)**: `.env`의 `MAIL_TLS_CERT`, `MAIL_TLS_KEY` 공통 설정 (API SMTP, Haraka, IMAP 자동 적용)
* **Haraka SMTP**: `C:\LEMail\services\haraka\config\tls_cert.pem`, `tls_key.pem`으로 복사

```powershell
# Haraka TLS 인증서 복사
mkdir C:\LEMail\services\haraka\config -Force
copy C:\LEMail\ssl\fullchain.pem C:\LEMail\services\haraka\config\tls_cert.pem
copy C:\LEMail\ssl\privkey.pem C:\LEMail\services\haraka\config\tls_key.pem
```

---

## 7. Nginx for Windows 리버스 프록시 구성

### 7.1 공통 보안 차단 스니펫 생성 (`C:\nginx\conf\lemail-security.conf`)
자동화 스캐너(`.env`, `.git`, `.php`, WordPress 등)의 요청이 Next.js 백엔드까지 전달되지 않도록 앞단에서 차단하는 공통 보안 규칙 파일을 생성합니다.
> **참고**: Nginx에서 `location` 규칙은 `http` 전역이 아닌 **각 `server` 블록마다 개별 적용**되므로, 아래 7.2의 모든 HTTPS `server` 블록(`mail`, `console`, `m`, `platform`, `desk`, `drive`)에 빠짐없이 `include`해야 합니다.

```nginx
# 1. 숨김 파일(.env, .git, .htaccess 등) 접근 전면 차단
location ~ /\.(?!well-known) {
    deny all;
    return 404;
}

# 2. 불필요한 PHP/CGI/WordPress/자동화 스캐너 경로 차단 (즉시 연결 종료)
location ~* \.(php|asp|aspx|jsp|cgi)$ {
    return 444;
}
location ~* ^/(wp-admin|wp-login|wp-content|xmlrpc|phpmyadmin|autodiscover|boaform|HNAP1) {
    return 444;
}
```

### 7.2 `C:\nginx\conf\nginx.conf` 작성
`C:\nginx\conf\nginx.conf` 파일을 작성합니다:

```nginx
worker_processes 1;

events {
    worker_connections 2048;
}

http {
    include mime.types;
    default_type application/octet-stream;
    client_max_body_size 50M;

    # 0. 도메인 없는 IP 직접 접속 및 알 수 없는 Host 헤더 스캐닝 차단
    server {
        listen 80 default_server;
        listen 443 ssl default_server;
        http2 on;
        server_name _;

        ssl_certificate C:/LEMail/ssl/fullchain.pem;
        ssl_certificate_key C:/LEMail/ssl/privkey.pem;
        return 444;
    }

    # 1. HTTP -> HTTPS 리다이렉트
    server {
        listen 80;
        server_name mail.yourdomain.com console.yourdomain.com m.yourdomain.com platform.yourdomain.com desk.yourdomain.com drive.yourdomain.com;
        return 301 https://$host$request_uri;
    }

    # 2. HTTPS 메인 웹 서버
    server {
        listen 443 ssl;
        http2 on;
        server_name mail.yourdomain.com;

        ssl_certificate C:/LEMail/ssl/fullchain.pem;
        ssl_certificate_key C:/LEMail/ssl/privkey.pem;
        ssl_protocols TLSv1.2 TLSv1.3;

        include lemail-security.conf;

        location / {
            proxy_pass http://127.0.0.1:9000;
            proxy_http_version 1.1;
            proxy_set_header Upgrade $http_upgrade;
            proxy_set_header Connection "upgrade";
            proxy_set_header Host $host;
            proxy_set_header X-Real-IP $remote_addr;
            proxy_set_header X-Forwarded-For $proxy_add_x_forwarded_for;
            proxy_set_header X-Forwarded-Proto $scheme;
        }

        location /api {
            proxy_pass http://127.0.0.1:9200;
            proxy_http_version 1.1;
            proxy_set_header Upgrade $http_upgrade;
            proxy_set_header Connection "upgrade";
            proxy_set_header Host $host;
            proxy_set_header X-Real-IP $remote_addr;
            proxy_set_header X-Forwarded-For $proxy_add_x_forwarded_for;
            proxy_set_header X-Forwarded-Proto $scheme;
            proxy_read_timeout 300s;
        }
    }

    # 2-2. Admin Console HTTPS (예: console.yourdomain.com, 시스템 관리자 전용)
    server {
        listen 443 ssl;
        http2 on;
        server_name console.yourdomain.com;

        ssl_certificate C:/LEMail/ssl/fullchain.pem;
        ssl_certificate_key C:/LEMail/ssl/privkey.pem;
        ssl_protocols TLSv1.2 TLSv1.3;

        include lemail-security.conf;

        location / {
            proxy_pass http://127.0.0.1:9100;
            proxy_http_version 1.1;
            proxy_set_header Upgrade $http_upgrade;
            proxy_set_header Connection "upgrade";
            proxy_set_header Host $host;
            proxy_set_header X-Real-IP $remote_addr;
            proxy_set_header X-Forwarded-For $proxy_add_x_forwarded_for;
            proxy_set_header X-Forwarded-Proto $scheme;
        }

        location /api {
            proxy_pass http://127.0.0.1:9200;
            proxy_http_version 1.1;
            proxy_set_header Upgrade $http_upgrade;
            proxy_set_header Connection "upgrade";
            proxy_set_header Host $host;
            proxy_set_header X-Real-IP $remote_addr;
            proxy_set_header X-Forwarded-For $proxy_add_x_forwarded_for;
            proxy_set_header X-Forwarded-Proto $scheme;
            proxy_read_timeout 300s;
        }
    }

    # 3. Mobile PWA HTTPS (예: m.yourdomain.com, 필요 시 도메인/인증서 설정)
    server {
        listen 443 ssl;
        http2 on;
        server_name m.yourdomain.com;

        # SAN 멀티도메인 통합 인증서 사용 (별도 인증서 사용 시 모바일 전용 경로로 변경)
        ssl_certificate C:/LEMail/ssl/fullchain.pem;
        ssl_certificate_key C:/LEMail/ssl/privkey.pem;
        ssl_protocols TLSv1.2 TLSv1.3;

        include lemail-security.conf;

        location / {
            proxy_pass http://127.0.0.1:9300;
            proxy_http_version 1.1;
            proxy_set_header Upgrade $http_upgrade;
            proxy_set_header Connection "upgrade";
            proxy_set_header Host $host;
            proxy_set_header X-Real-IP $remote_addr;
            proxy_set_header X-Forwarded-For $proxy_add_x_forwarded_for;
            proxy_set_header X-Forwarded-Proto $scheme;
        }

        location /api {
            proxy_pass http://127.0.0.1:9200;
            proxy_http_version 1.1;
            proxy_set_header Upgrade $http_upgrade;
            proxy_set_header Connection "upgrade";
            proxy_set_header Host $host;
            proxy_set_header X-Real-IP $remote_addr;
            proxy_set_header X-Forwarded-For $proxy_add_x_forwarded_for;
            proxy_set_header X-Forwarded-Proto $scheme;
            proxy_read_timeout 300s;
        }
    }

    # 4. Platform Console HTTPS (예: platform.yourdomain.com, SaaS 테넌트/요금제 운영 콘솔)
    server {
        listen 443 ssl;
        http2 on;
        server_name platform.yourdomain.com;

        ssl_certificate C:/LEMail/ssl/fullchain.pem;
        ssl_certificate_key C:/LEMail/ssl/privkey.pem;
        ssl_protocols TLSv1.2 TLSv1.3;

        include lemail-security.conf;

        location / {
            proxy_pass http://127.0.0.1:9400;
            proxy_http_version 1.1;
            proxy_set_header Upgrade $http_upgrade;
            proxy_set_header Connection "upgrade";
            proxy_set_header Host $host;
            proxy_set_header X-Real-IP $remote_addr;
            proxy_set_header X-Forwarded-For $proxy_add_x_forwarded_for;
            proxy_set_header X-Forwarded-Proto $scheme;
        }

        location /api {
            proxy_pass http://127.0.0.1:9200;
            proxy_http_version 1.1;
            proxy_set_header Upgrade $http_upgrade;
            proxy_set_header Connection "upgrade";
            proxy_set_header Host $host;
            proxy_set_header X-Real-IP $remote_addr;
            proxy_set_header X-Forwarded-For $proxy_add_x_forwarded_for;
            proxy_set_header X-Forwarded-Proto $scheme;
            proxy_read_timeout 300s;
        }
    }

    # 5. Desk PWA HTTPS (예: desk.yourdomain.com, 업무 데스크 칸반·게시판·예약·방문객)
    server {
        listen 443 ssl;
        http2 on;
        server_name desk.yourdomain.com;

        ssl_certificate C:/LEMail/ssl/fullchain.pem;
        ssl_certificate_key C:/LEMail/ssl/privkey.pem;
        ssl_protocols TLSv1.2 TLSv1.3;

        include lemail-security.conf;

        location / {
            proxy_pass http://127.0.0.1:9500;
            proxy_http_version 1.1;
            proxy_set_header Upgrade $http_upgrade;
            proxy_set_header Connection "upgrade";
            proxy_set_header Host $host;
            proxy_set_header X-Real-IP $remote_addr;
            proxy_set_header X-Forwarded-For $proxy_add_x_forwarded_for;
            proxy_set_header X-Forwarded-Proto $scheme;
        }

        location /api {
            proxy_pass http://127.0.0.1:9200;
            proxy_http_version 1.1;
            proxy_set_header Upgrade $http_upgrade;
            proxy_set_header Connection "upgrade";
            proxy_set_header Host $host;
            proxy_set_header X-Real-IP $remote_addr;
            proxy_set_header X-Forwarded-For $proxy_add_x_forwarded_for;
            proxy_set_header X-Forwarded-Proto $scheme;
            proxy_read_timeout 300s;
        }
    }

    # 6. Drive PWA HTTPS (예: drive.yourdomain.com, 개인·팀 파일 저장소 및 외부 공유)
    server {
        listen 443 ssl;
        http2 on;
        server_name drive.yourdomain.com;

        ssl_certificate C:/LEMail/ssl/fullchain.pem;
        ssl_certificate_key C:/LEMail/ssl/privkey.pem;
        ssl_protocols TLSv1.2 TLSv1.3;

        include lemail-security.conf;

        location / {
            proxy_pass http://127.0.0.1:9600;
            proxy_http_version 1.1;
            proxy_set_header Upgrade $http_upgrade;
            proxy_set_header Connection "upgrade";
            proxy_set_header Host $host;
            proxy_set_header X-Real-IP $remote_addr;
            proxy_set_header X-Forwarded-For $proxy_add_x_forwarded_for;
            proxy_set_header X-Forwarded-Proto $scheme;
        }

        location /api {
            proxy_pass http://127.0.0.1:9200;
            proxy_http_version 1.1;
            proxy_set_header Upgrade $http_upgrade;
            proxy_set_header Connection "upgrade";
            proxy_set_header Host $host;
            proxy_set_header X-Real-IP $remote_addr;
            proxy_set_header X-Forwarded-For $proxy_add_x_forwarded_for;
            proxy_set_header X-Forwarded-Proto $scheme;
            proxy_read_timeout 300s;
        }
    }
}
```

### Nginx Windows 서비스 등록 (NSSM)
```powershell
nssm install Nginx "C:\nginx\nginx.exe"
nssm set Nginx AppDirectory "C:\nginx"
nssm set Nginx Description "LEMail Frontend Nginx Reverse Proxy"
nssm set Nginx Start SERVICE_AUTO_START
nssm start Nginx
```

---

## 8. Windows 프로세스 상시화 및 서비스 등록 (PM2 / NSSM)

LEMail의 8대 핵심 서비스(Core API, Webmail, Admin Console, Mobile PWA, Platform Console, Desk PWA, IMAP, Haraka)를 상시 구동하고 재부팅 시 자동 시작하도록 구성합니다.  
**[방법 1] PM2 프로세스 매니저**를 사용하면 실시간 리소스 모니터링 및 통합 로그 관리가 편리하며, **[방법 2] NSSM**을 사용하면 각 서비스를 Windows 표준 서비스(`services.msc`)로 직접 등록할 수 있습니다.

---

### 8.1 [방법 1] PM2 프로세스 매니저를 통한 등록 및 실행 (권장)

배포 루트 디렉터리에 포함된 `ecosystem.config.js`를 활용하여 7대 서비스를 원클릭으로 등록 및 실행합니다(기본 배포 패키지에 포함된 `services/imap/bin/lemail-imap.exe` Rust 네이티브 바이너리를 자동 감지하여 실행합니다).

#### (1) PM2 글로벌 설치 및 확인
관리자 권한 PowerShell에서 실행:
```powershell
npm install -g pm2
pm2 -v
```

#### (2) `ecosystem.config.js` 설정 확인
LEMail 배포 패키지 루트 디렉터리(`C:\LEMail`)에 `ecosystem.config.js` 파일이 기본 포함되어 있습니다 (`services/imap/bin/lemail-imap.exe` Rust v2 네이티브 바이너리 실행 기준):

```javascript
module.exports = {
  apps: [
    {
      name: 'lemail-api',
      cwd: './apps/api',
      script: 'bin/lemail-api.exe',
      interpreter: 'none',
      instances: 1,
      exec_mode: 'fork',
      autorestart: true,
      max_restarts: 10,
      restart_delay: 5000,
      watch: false,
      max_memory_restart: '1G',
      time: true,
      env: {
        NODE_ENV: 'production',
        PORT: 9200,
        RUST_LOG: 'info',
      },
    },
    {
      name: 'lemail-web',
      cwd: './apps/web',
      script: 'scripts/start.js',
      instances: 1,
      exec_mode: 'fork',
      node_args: '--max-old-space-size=2048',
      autorestart: true,
      max_restarts: 10,
      restart_delay: 5000,
      watch: false,
      max_memory_restart: '2G',
      time: true,
      env: {
        NODE_ENV: 'production',
        PORT: 9000,
      },
    },
    {
      name: 'lemail-console',
      cwd: './apps/console',
      script: 'scripts/start.js',
      instances: 1,
      exec_mode: 'fork',
      node_args: '--max-old-space-size=2048',
      autorestart: true,
      max_restarts: 10,
      restart_delay: 5000,
      watch: false,
      max_memory_restart: '2G',
      time: true,
      env: {
        NODE_ENV: 'production',
        PORT: 9100,
      },
    },
    {
      name: 'lemail-mobile',
      cwd: './apps/mobile',
      script: 'scripts/start.js',
      instances: 1,
      exec_mode: 'fork',
      node_args: '--max-old-space-size=2048',
      autorestart: true,
      max_restarts: 10,
      restart_delay: 5000,
      watch: false,
      max_memory_restart: '2G',
      time: true,
      env: {
        NODE_ENV: 'production',
        PORT: 9300,
      },
    },
    {
      name: 'lemail-platform',
      cwd: './apps/platform',
      script: '../../node_modules/next/dist/bin/next',
      args: 'start -p 9400',
      instances: 1,
      exec_mode: 'fork',
      node_args: '--max-old-space-size=2048',
      autorestart: true,
      max_restarts: 10,
      restart_delay: 5000,
      watch: false,
      max_memory_restart: '2G',
      time: true,
      env: {
        NODE_ENV: 'production',
        PORT: 9400,
      },
    },
    {
      name: 'lemail-desk',
      cwd: './apps/desk',
      script: '../../node_modules/next/dist/bin/next',
      args: 'start -p 9500',
      instances: 1,
      exec_mode: 'fork',
      node_args: '--max-old-space-size=2048',
      autorestart: true,
      max_restarts: 10,
      restart_delay: 5000,
      watch: false,
      max_memory_restart: '2G',
      time: true,
      env: {
        NODE_ENV: 'production',
        PORT: 9500,
      },
    },
    {
      name: 'lemail-drive',
      cwd: './apps/drive',
      script: '../../node_modules/next/dist/bin/next',
      args: 'start -p 9600',
      instances: 1,
      exec_mode: 'fork',
      node_args: '--max-old-space-size=2048',
      autorestart: true,
      max_restarts: 10,
      restart_delay: 5000,
      watch: false,
      max_memory_restart: '2G',
      time: true,
      env: {
        NODE_ENV: 'production',
        PORT: 9600,
      },
    },
    {
      name: 'lemail-imap',
      cwd: './services/imap',
      script: 'bin/lemail-imap.exe',
      interpreter: 'none',
      instances: 1,
      exec_mode: 'fork',
      autorestart: true,
      max_restarts: 10,
      restart_delay: 5000,
      watch: false,
      max_memory_restart: '512M',
      time: true,
      env: {
        RUST_LOG: 'info',
      },
    },
    {
      name: 'lemail-haraka',
      cwd: './services/haraka',
      script: 'index.js',
      instances: 1,
      exec_mode: 'fork',
      node_args: '--max-old-space-size=2048',
      autorestart: true,
      max_restarts: 10,
      restart_delay: 5000,
      watch: false,
      max_memory_restart: '2G',
      time: true,
      env: {
        NODE_ENV: 'production',
      },
    },
  ],
};
```

#### (3) 서비스 일괄 시작
LEMail 설치 루트 디렉터리(`C:\LEMail`)에서 실행합니다:

```powershell
cd C:\LEMail

# PM2 설정 파일로 7대 서비스 일괄 기동
pm2 start ecosystem.config.js

# 구동 상태 확인
pm2 status
```

출력 예시:
```text
┌────┬─────────────────┬─────────────┬─────────┬─────────┬──────────┬────────┬──────┬───────────┬──────────┬──────────┐
│ id │ name            │ namespace   │ version │ mode    │ pid      │ uptime │ ↺    │ status    │ cpu      │ mem      │
├────┼─────────────────┼─────────────┼─────────┼─────────┼──────────┼────────┼──────┼───────────┼──────────┼──────────┤
│ 0  │ lemail-api      │ default     │ 1.6.0   │ fork    │ 12345    │ 10s    │ 0    │ online    │ 0.5%     │ 120.4 MB │
│ 1  │ lemail-web      │ default     │ 1.6.0   │ fork    │ 12346    │ 10s    │ 0    │ online    │ 0.2%     │ 85.1 MB  │
│ 2  │ lemail-console  │ default     │ 1.6.0   │ fork    │ 12347    │ 10s    │ 0    │ online    │ 0.1%     │ 78.4 MB  │
│ 3  │ lemail-mobile   │ default     │ 1.6.0   │ fork    │ 12348    │ 10s    │ 0    │ online    │ 0.2%     │ 82.5 MB  │
│ 4  │ lemail-platform │ default     │ 1.6.0   │ fork    │ 12349    │ 10s    │ 0    │ online    │ 0.1%     │ 76.8 MB  │
│ 5  │ lemail-desk     │ default     │ 1.6.0   │ fork    │ 12350    │ 10s    │ 0    │ online    │ 0.1%     │ 78.4 MB  │
│ 6  │ lemail-drive    │ default     │ 1.7.9   │ fork    │ 12351    │ 10s    │ 0    │ online    │ 0.1%     │ 78.4 MB  │
│ 7  │ lemail-imap     │ default     │ 1.6.0   │ fork    │ 12352    │ 10s    │ 0    │ online    │ 0.1%     │ 18.2 MB  │
│ 8  │ lemail-haraka   │ default     │ 1.6.0   │ fork    │ 12353    │ 10s    │ 0    │ online    │ 0.1%     │ 72.3 MB  │
└────┴─────────────────┴─────────────┴─────────┴─────────┴──────────┴────────┴──────┴───────────┴──────────┴──────────┘
```

#### (4) PM2 주요 운영 관리 명령어

| 작업 | PowerShell 명령어 | 설명 |
| :--- | :--- | :--- |
| **전체 프로세스 기동** | `pm2 start ecosystem.config.js` | 7대 서비스 일괄 등록 및 기동 |
| **상태 확인** | `pm2 status` | CPU, 메모리, 상태, 재시작 횟수 확인 |
| **실시간 로그 모니터링** | `pm2 logs` | 전체 서비스 실시간 스트리밍 로그 |
| **특정 서비스 로그** | `pm2 logs lemail-api` | `lemail-api`, `lemail-web`, `lemail-console`, `lemail-mobile`, `lemail-platform`, `lemail-desk`, `lemail-drive`, `lemail-imap`, `lemail-haraka` 개별 로그 |
| **리소스 대시보드** | `pm2 monit` | 실시간 CPU 및 메모리 터미널 대시보드 |
| **무중단 리로드** | `pm2 reload ecosystem.config.js` | 무중단 순차적 재기동 |
| **전체 재시작** | `pm2 restart ecosystem.config.js` | 전체 프로세스 재시작 |
| **전체 중지** | `pm2 stop ecosystem.config.js` | 전체 서비스 일시 정지 |
| **프로세스 삭제** | `pm2 delete ecosystem.config.js` | PM2 등록 목록에서 삭제 |

#### (5) Windows 부팅 시 자동 시작 등록 (2가지 방식 중 택1)

**방식 A. NSSM을 통해 PM2 서비스를 Windows 서비스로 등록 (가장 안정적):**
```powershell
# PM2 bin 경로 확인 (예: C:\Users\<사용자>\AppData\Roaming\npm\pm2.cmd 또는 npm root -g)
# NSSM으로 PM2 resurrect 실행 등록
nssm install LEMail-PM2 "C:\Program Files\nodejs\node.exe" "C:\Users\<Administrator>\AppData\Roaming\npm\node_modules\pm2\bin\pm2" "resurrect"
nssm set LEMail-PM2 AppDirectory "C:\LEMail"
nssm set LEMail-PM2 Description "LEMail Enterprise PM2 Process Manager"
nssm set LEMail-PM2 Start SERVICE_AUTO_START

# 현재 상태 저장 및 서비스 시작
pm2 save
nssm start LEMail-PM2
```

**방식 B. `pm2-windows-service` 모듈 활용:**
```powershell
npm install -g pm2-windows-service
pm2-service-install
# 안내에 따라 서비스 등록 후:
pm2 save
```

#### (6) PM2 로그 로테이션(Logrotate) 설정 (권장)
로그 파일이 디스크 용량을 지속해서 잠식하지 않도록 `pm2-logrotate` 모듈을 설치합니다:

```powershell
pm2 install pm2-logrotate
pm2 set pm2-logrotate:max_size 50M
pm2 set pm2-logrotate:retain 10
pm2 set pm2-logrotate:compress true
```

---

### 8.2 [방법 2] NSSM을 통한 마이크로서비스 개별 Windows 서비스 등록

각 마이크로서비스를 Windows 개별 서비스로 분리하여 `services.msc`에서 직접 제어하고자 하는 경우 아래 명령어를 순서대로 실행합니다:

#### (1) `LEMail-API` 등록
```powershell
nssm install LEMail-API "C:\LEMail\apps\api\bin\lemail-api.exe"
nssm set LEMail-API AppDirectory "C:\LEMail\apps\api"
nssm set LEMail-API AppEnvironmentExtra "NODE_ENV=production" "RUST_LOG=info"
nssm set LEMail-API Description "LEMail Core REST API & Inbound ESMTP Service"
nssm set LEMail-API Start SERVICE_AUTO_START
```

#### (2) `LEMail-Web` 등록
```powershell
nssm install LEMail-Web "C:\Program Files\nodejs\node.exe" "C:\LEMail\apps\web\scripts\start.js"
nssm set LEMail-Web AppDirectory "C:\LEMail\apps\web"
nssm set LEMail-Web AppEnvironmentExtra "NODE_ENV=production"
nssm set LEMail-Web Description "LEMail Next.js Webmail Client"
nssm set LEMail-Web Start SERVICE_AUTO_START
```

#### (3) `LEMail-Console` 등록
```powershell
nssm install LEMail-Console "C:\Program Files\nodejs\node.exe" "C:\LEMail\apps\console\scripts\start.js"
nssm set LEMail-Console AppDirectory "C:\LEMail\apps\console"
nssm set LEMail-Console AppEnvironmentExtra "NODE_ENV=production" "PORT=9100"
nssm set LEMail-Console Description "LEMail Next.js Admin Console"
nssm set LEMail-Console Start SERVICE_AUTO_START
```

#### (4) `LEMail-Mobile` 등록
```powershell
nssm install LEMail-Mobile "C:\Program Files\nodejs\node.exe" "C:\LEMail\apps\mobile\scripts\start.js"
nssm set LEMail-Mobile AppDirectory "C:\LEMail\apps\mobile"
nssm set LEMail-Mobile AppEnvironmentExtra "NODE_ENV=production" "PORT=9300"
nssm set LEMail-Mobile Description "LEMail Next.js Mobile PWA Client"
nssm set LEMail-Mobile Start SERVICE_AUTO_START
```

#### (5) `LEMail-Platform` 등록
```powershell
nssm install LEMail-Platform "C:\Program Files\nodejs\node.exe" "C:\LEMail\node_modules\next\dist\bin\next start -p 9400"
nssm set LEMail-Platform AppDirectory "C:\LEMail\apps\platform"
nssm set LEMail-Platform AppEnvironmentExtra "NODE_ENV=production" "PORT=9400"
nssm set LEMail-Platform Description "LEMail Next.js Platform Console"
nssm set LEMail-Platform Start SERVICE_AUTO_START
```

#### (5-2) `LEMail-Desk` 등록
```powershell
nssm install LEMail-Desk "C:\Program Files\nodejs\node.exe" "C:\LEMail\node_modules\next\dist\bin\next start -p 9500"
nssm set LEMail-Desk AppDirectory "C:\LEMail\apps\desk"
nssm set LEMail-Desk AppEnvironmentExtra "NODE_ENV=production" "PORT=9500"
nssm set LEMail-Desk Description "LEMail Next.js Desk PWA Client"
nssm set LEMail-Desk Start SERVICE_AUTO_START
```

#### (5-3) `LEMail-Drive` 등록
```powershell
nssm install LEMail-Drive "C:\Program Files\nodejs\node.exe" "C:\LEMail\node_modules\next\dist\bin\next start -p 9600"
nssm set LEMail-Drive AppDirectory "C:\LEMail\apps\drive"
nssm set LEMail-Drive AppEnvironmentExtra "NODE_ENV=production" "PORT=9600"
nssm set LEMail-Drive Description "LEMail Next.js Drive PWA Client"
nssm set LEMail-Drive Start SERVICE_AUTO_START
```

#### (6) `LEMail-IMAP` 등록
```powershell
# 기본 Rust v2 네이티브 바이너리 실행:
nssm install LEMail-IMAP "C:\LEMail\services\imap\bin\lemail-imap.exe"
nssm set LEMail-IMAP AppDirectory "C:\LEMail\services\imap"
nssm set LEMail-IMAP AppEnvironmentExtra "RUST_LOG=info"
# (--imap-v1 Node.js 패키지 사용 시 위 명령 대신 아래 명령 사용)
# nssm install LEMail-IMAP "C:\Program Files\nodejs\node.exe" "C:\LEMail\services\imap\dist\index.js"
# nssm set LEMail-IMAP AppEnvironmentExtra "NODE_ENV=production"
nssm set LEMail-IMAP Description "LEMail IMAP4rev1 Microservice (Rust v2)"
nssm set LEMail-IMAP Start SERVICE_AUTO_START
```

#### (7) `LEMail-Haraka` 등록
```powershell
nssm install LEMail-Haraka "C:\Program Files\nodejs\node.exe" "C:\LEMail\services\haraka\index.js"
nssm set LEMail-Haraka AppDirectory "C:\LEMail\services\haraka"
nssm set LEMail-Haraka AppEnvironmentExtra "NODE_ENV=production"
nssm set LEMail-Haraka Description "LEMail Haraka Outbound Relay MTA"
nssm set LEMail-Haraka Start SERVICE_AUTO_START
```

#### (8) 서비스 일괄 시작 및 상태 확인
```powershell
nssm start LEMail-API
nssm start LEMail-Web
nssm start LEMail-Console
nssm start LEMail-Mobile
nssm start LEMail-Platform
nssm start LEMail-Desk
nssm start LEMail-Drive
nssm start LEMail-IMAP
nssm start LEMail-Haraka

# Windows 서비스 구동 확인
Get-Service -Name "LEMail*", "Nginx", "ClamAV*", "Memurai"
```

---

## 9. Windows 방화벽 및 포트 포워딩

```powershell
# 1. 웹 & 메일 포트 허용
New-NetFirewallRule -DisplayName "LEMail HTTP (80)" -Direction Inbound -LocalPort 80 -Protocol TCP -Action Allow
New-NetFirewallRule -DisplayName "LEMail HTTPS (443)" -Direction Inbound -LocalPort 443 -Protocol TCP -Action Allow
New-NetFirewallRule -DisplayName "LEMail SMTP Standard (25)" -Direction Inbound -LocalPort 25 -Protocol TCP -Action Allow
New-NetFirewallRule -DisplayName "LEMail IMAP (1143)" -Direction Inbound -LocalPort 1143 -Protocol TCP -Action Allow
New-NetFirewallRule -DisplayName "LEMail IMAPS (1993)" -Direction Inbound -LocalPort 1993 -Protocol TCP -Action Allow

# 2. 외부 25번 포트를 LEMail 수신 포트(2525)로 포트포워딩
netsh interface portproxy add v4tov4 listenport=25 listenaddress=0.0.0.0 connectport=2525 connectaddress=127.0.0.1
```

> [!IMPORTANT]
> **내부 애플리케이션 포트(`9000~9600`) 외부 직접 노출 금지**
> * `9000`(Web), `9100`(Console), `9200`(API), `9300`(Mobile), `9400`(Platform), `9500`(Desk), `9600`(Drive) 포트는 반드시 Nginx 리버스 프록시(`80/443`)를 통해서만 접근되도록 유지하고, Windows Defender 방화벽이나 클라우드 보안 그룹에서 외부 인바운드로 직접 허용하지 마세요.

---

## 10. 설치 후 최종 검증

1. 웹 브라우저에서 웹메일(`https://mail.yourdomain.com`), 업무 데스크(`https://desk.yourdomain.com`), 드라이브(`https://drive.yourdomain.com`), 관리자 콘솔(`https://console.yourdomain.com`) 및 플랫폼 콘솔(`https://platform.yourdomain.com`) 접속.
2. 관리자 콘솔에서 초기 관리자 계정(`admin@yourdomain.com`, `SYSTEM_ADMIN` 권한)으로 로그인.
3. 관리자 메뉴 ➔ **링크 관리 (`/links`)**에서 웹메일·업무 데스크·드라이브 서비스 도메인 URL 등록.
3. 관리자 메뉴 ➔ **스팸 & 보안 관리 (`/spam-rules`)**에서 ClamAV 연결 테스트 (`127.0.0.1:3310` 성공 확인).
4. 관리자 메뉴 ➔ **도메인 관리 (`/domains`)**에서 도메인 등록 후 **도메인 헬스체크**를 실행하여 SPF/DKIM/DMARC 및 **Spamhaus RBL 평판(미등재)** 상태 확인.
5. 도메인 및 사서함 계정을 생성하고 메일 송수신 및 IMAP 클라이언트 연동을 확인합니다.

> [!WARNING]
> **Windows DNS 설정 및 Spamhaus RBL 주의사항**
> * LEMail은 외부 SMTP 수신 시 `zen.spamhaus.org` 실시간 RBL 검사를 기본 수행합니다.
> * Windows 네트워크 어댑터의 DNS 서버가 Google(`8.8.8.8`), Cloudflare(`1.1.1.1`) 등 공용 DNS로 설정되어 있으면 Spamhaus 정책 차단 응답(`127.255.255.254`)으로 인해 정상 외부 메일이 `554 5.7.1`로 차단될 수 있습니다.
> * 운영 서버에서는 **ISP/사내 전용 DNS 또는 Windows Server DNS 역할(로컬 재귀 리졸버)**을 사용하시고, 불가피한 경우 `C:\LEMail\.env`에서 `SMTP_RBL_SERVERS=spamlist.or.kr` 또는 `SMTP_RBL_ENABLED=false`로 조정하십시오. (상세 안내: [설치 가이드 개요](README.md#-spamhaus-rbl-dnsbl-연동-및-dns--ip-평판-관리))
