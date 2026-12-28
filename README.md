# LEMail (LineEdge Enterprise Mail Platform)

<p align="center">
  <strong>안정성과 고성능을 제공하는 기업용 올인원 메일 서버 & 웹메일 플랫폼</strong>
</p>

<p align="center">
  <img src="https://img.shields.io/badge/Node.js-20+-339933?style=flat-square&logo=node.js&logoColor=white" alt="Node.js" />
  <img src="https://img.shields.io/badge/TypeScript-5.x-3178C6?style=flat-square&logo=typescript&logoColor=white" alt="TypeScript" />
  <img src="https://img.shields.io/badge/Rust-2021-000000?style=flat-square&logo=rust&logoColor=white" alt="Rust" />
  <img src="https://img.shields.io/badge/Next.js-16.x-000000?style=flat-square&logo=next.js&logoColor=white" alt="Next.js" />
  <img src="https://img.shields.io/badge/React-19-61DAFB?style=flat-square&logo=react&logoColor=black" alt="React" />
  <img src="https://img.shields.io/badge/Turborepo-2.x-EF4444?style=flat-square&logo=turborepo&logoColor=white" alt="Turborepo" />
  <img src="https://img.shields.io/badge/MySQL-8.x-4479A1?style=flat-square&logo=mysql&logoColor=white" alt="MySQL" />
  <img src="https://img.shields.io/badge/Redis-7.x-DC382D?style=flat-square&logo=redis&logoColor=white" alt="Redis" />
</p>

---

## 📌 개요 (Overview)

**LEMail**은 모던 아키텍처 기반의 고성능 엔터프라이즈 메일 & 협업 플랫폼입니다.
**Turborepo** 기반의 모노레포 구조로 설계되어 있으며, 대용량 트래픽 환경에서도 안정적인 메일 수신(SMTP Ingestion), 비동기 MIME 파싱 및 다층 스팸·바이러스 방어, Haraka 기반 아웃바운드 발송(MTA), 표준 IMAP4rev1 서비스, 데스크톱/모바일(PWA) 웹메일, 주소록·캘린더·조직도, 그리고 통합 시스템 관리자 콘솔을 제공합니다.

---

## 📚 엔지니어링 및 배포 문서 (Documentation)

- 📊 **[사용 인원별 시스템 리소스 및 용량 산정 가이드](docs/시스템_리소스_및_용량_산정_가이드.md)**: 100명 ~ 10,000명 이상 전 구간 인프라/하드웨어 스펙, 동시접속 산정식, DB/스토리지 IOPS
- 🌐 **[멀티 인스턴스 및 고가용성(HA) 구성 가이드](docs/멀티_인스턴스_고가용성_구성_가이드.md)**: L4/L7 로드밸런싱, NFS 공유 스토리지, 무상태 API/IMAP/Haraka 스케일 아웃
- 🛠️ **[운영체제별 설치 및 배포 가이드](docs/설치/README.md)**:
  - 🐧 [Linux (Baremetal/VM) 설치 가이드](docs/설치/linux-install.md) (`systemd` 서비스 등록)
  - 🪟 [Windows Server 설치 가이드](docs/설치/windows-install.md) (NSSM 서비스 등록)
  - 🐳 [Docker & Compose 설치 가이드](docs/설치/docker-install.md) (원클릭 컨테이너 배포)
- 📦 **[난독화 배포 패키지 생성 가이드](#-난독화-배포-패키지-생성-obfuscated-distribution-packaging)**: 소스코드 난독화(Obfuscation) 및 고객사 전달용 독립 ZIP 패키지 생성
- 🏷️ **[버전 관리 및 릴리즈 가이드](#-버전-관리-및-릴리즈-version--release-management)**: standard-version 기반 SemVer 및 CHANGELOG 자동화 워크플로우

---

## 🏛 시스템 아키텍처 (System Architecture)

```
                             [ 외부 메일 서버 / 클라이언트 ]
                                           │
                                            │ (Console: 9100)
         ┌─────────────────────────┬───────┴─────────────────┬─────────────────────────┬─────────────────────────┐
         │ (SMTP Inbound: 2525)    │ (IMAP: 1143 / 1993)     │ (Web: 9000)             │ (Console: 9100)         │ (Mobile PWA: 9300)
         ▼                         ▼                         ▼                         ▼                         ▼
┌──────────────────┐      ┌──────────────────┐      ┌──────────────────┐      ┌──────────────────┐      ┌──────────────────┐
│  apps/api        │      │ services/imap    │      │  apps/web        │      │  apps/console    │      │  apps/mobile     │
│ (Rust SMTP In)   │      │ (Rust IMAP4rev1) │      │  (Next.js 16)    │      │ (Admin Console)  │      │  (Next.js 16 PWA)│
└────────┬─────────┘      └────────┬─────────┘      └────────┬─────────┘      └────────┬─────────┘      └────────┬─────────┘
         │                         │                         │                         │                         │
         ▼                         │                         └─────────────────────────┴────────────┬────────────┘
 ┌───────────────┐                 │                                      ▼
 │ Raw Spooling  │                 │                             ┌──────────────────┐
 │ (Disk Spool)  │                 │                             │  apps/api        │
 └───────┬───────┘                 │                             │  (REST API /     │
         │                         │                             │   Swagger Docs)  │
         ▼                         │                             └────────┬─────────┘
 ┌───────────────┐                 │                                      │ (Outbound Send)
 │  Redis Queue  │                 │                                      ▼
 └───────┬───────┘                 │                             ┌──────────────────┐
         │ (Job Pop)               │                             │ services/haraka  │
         ▼                         │                             │ (Outbound MTA /  │
 ┌───────────────┐                 │                             │  Relay Engine)   │
 │ Tokio Workers │                 │                             └────────┬─────────┘
 │ (MIME/Spam/AV)│                 │                                      │
 └───────┬───────┘                 │                                      ▼
         │                         │                             [ 외부 수신 메일 서버 ]
         ▼                         ▼
 ┌─────────────────────────────────────────────────────────────────────────────────┐
 │                                   공통 인프라                                    │
 │  - MySQL 8.x  : 계정, 조직도, 도메인, 폴더, 메일, 주소록, 캘린더, 암호화 시스템 설정 │
 │  - Redis 7.x  : 인바운드 큐, 사서함 캐시, 스팸/속도 제한, IMAP IDLE Pub/Sub        │
 │  - ClamAV     : 실시간 첨부파일 바이러스 검사 데몬 (선택 활성화, Port 3310)         │
 │  - File Store : mail-spool, mail-archive, mail-attachments, license, certs      │
 └─────────────────────────────────────────────────────────────────────────────────┘
```

---

## 📦 모노레포 패키지 구성 (Workspace Structure)

| 구분 | 이름 | 포트 | 설명 |
| :--- | :--- | :--- | :--- |
| **App** | `apps/api` | `9200` (HTTP)<br>`2525` (SMTP) | 코어 REST API 서버, ESMTP 수신 엔진, 스팸/보안/라이선스/협업 모듈 (Rust / Axum) |
| **App** | `apps/web` | `9000` (HTTP) | 데스크톱 웹메일(메일·주소록·캘린더) 및 PWA 클라이언트 (Next.js 16 / React 19) |
| **App** | `apps/console` | `9100` (HTTP) | 시스템 관리자(`SYSTEM_ADMIN`) 전용 운영 콘솔 (Next.js 16 / React 19) |
| **App** | `apps/mobile` | `9300` (HTTP) | 모바일 최적화 웹메일, 주소록·캘린더 및 오프라인 PWA 클라이언트 (Next.js 16 / React 19) |
| **Service** | `services/imap` | `1143` (TCP/STARTTLS)<br>`1993` (IMAPS) | Rust(`tokio` + `tokio-rustls`) 기반 고성능 IMAP4rev1 마이크로서비스 |
| **Service** | `services/haraka` | `2526` (SMTP) | Haraka 기반 아웃바운드 MTA, 외부 릴레이(Smarthost) 및 라이선스 검증 연동 서비스 |
| **Package** | `packages/shared-types` | - | 프론트엔드/백엔드/마이크로서비스 간 공유 TypeScript 타입 및 인터페이스 |

---

## ✨ 주요 기능 (Key Features)

### 1. 메일 수신 파이프라인 및 다층 보안 방어 (Inbound SMTP & Security)
- **Early Reject & Open Relay 방지**: Redis 및 In-Memory 캐시를 통해 수신 사서함 활성화 상태를 $O(1)$로 검증하여 비인가 릴레이 및 불필요한 트래픽 차단.
- **비차단 디스크 스풀링 (Disk Spooling)**: 네트워크 스트림을 즉시 `.eml` 파일로 안전하게 기록(`mail-spool/`)하여 메모리 누수 방지.
- **Redis 비동기 큐 & 멀티스레드 MIME 파싱 (`Tokio` + `mail-parser`)**: 비동기 워커 태스크 풀을 이용해 MIME 헤더, 인코딩, 본문 및 대용량 첨부파일 파싱을 논블로킹으로 병렬 처리.
- **메일 인증 및 다층 스팸 필터링 (`spam` 모듈)**:
  - `mailauth` 기반 **SPF / DKIM / DMARC** 검증 및 DMARC 리포트 처리.
  - **베이지안(Bayesian) 스팸 학습 필터** 및 규칙 기반 스팸 점수 산정(`spam-score`, `spam-config`).
  - 스팸 의심 메일 자동 **격리함(Quarantine)** 분리 및 관리자/사용자 복구·영구 삭제 지원.
- **첨부파일 보안 & ClamAV 바이러스 검사**: ClamAV 데몬(`3310`) 연동을 통한 실시간 첨부파일 악성코드 검사 및 위험 확장자 차단.
- **계정 방어 (`account-defense`)**: 비정상 로그인/브루트포스 공격 탐지 및 자동 차단.
- **안전한 스토리지 아카이빙**: 날짜 기반 디렉터리(`mail-archive/YYYY-MM/`)로 원본 EML을 영구 보존하고, 첨부파일은 고유 경로로 격리 저장.

### 2. 고신뢰성 아웃바운드 발송 (Outbound Delivery)
- **Haraka 기반 아웃바운드 MTA**: 내장된 고속 Haraka SMTP 서버(`127.0.0.1:2526`)를 통한 신속한 메일 발송 및 바운스 처리.
- **DKIM 자동 서명 & 발송 속도 제한**: 발신 도메인별 DKIM 서명(`dkim-sign`) 및 계정/도메인별 아웃바운드 Rate Limit(`outbound-rate-limit`) 적용.
- **스마트호스트(Smarthost) 동적 릴레이**: 사내 릴레이나 외부 메일 서비스(AWS SES, Google Workspace 등) 연동을 관리자 콘솔(`apps/console`, `/settings`)에서 GUI로 실시간 설정.
- **자동 보낸편지함(Sent) 동기화**: 메일 발송 성공 시 사용자 계정의 보낸편지함 폴더에 자동 색인 및 저장.

### 3. 완벽한 표준 지원 IMAP4rev1 마이크로서비스
- **RFC 3501 표준 준수**: `LOGIN`, `SELECT`, `FETCH`, `STORE`, `SEARCH`, `COPY`, `APPEND`, `EXPUNGE`, `NOOP` 등 핵심 명령어 지원.
- **보안 통신 (TLS / STARTTLS)**: 평문 통신 방지를 위한 SAN X.509 SSL/TLS 인증서 및 STARTTLS 핸드셰이크 지원.
- **실시간 IMAP IDLE 지원**: Redis Pub/Sub을 연동하여 새 메일 인바운드 수신 즉시 Outlook, Thunderbird, 모바일 메일 앱에 Push 알림 전송.
- **메일 상태 플래그 동기화**: `\Seen` (읽음), `\Flagged` (중요), `\Answered` (답장), `\Deleted` (삭제) 플래그 완벽 지원.

### 4. 데스크톱 웹메일 & 모바일 전용 PWA (`apps/web`, `apps/mobile`)
- **Next.js 16 & React 19 + Tailwind CSS**: 데스크톱(`9000`)과 모바일 전용(`9300`) UI를 분리 제공하며, 두 앱 모두 **PWA(매니페스트 및 오프라인 페이지)**를 지원.
- **메일함 & 리치 에디터**: 기본 메일함(받은/보낸/임시/스팸/휴지통) 및 무제한 계층형 커스텀 폴더, Quill 리치 텍스트 에디터, 주소록 자동완성(`To`, `Cc`, `Bcc`), 드래그 앤 드롭 첨부파일, 원본 EML 보기 및 다운로드.
- **메일 백업 (`mail-backup`)**: 사용자/관리자 메일함 백업(암호화 ZIP 내보내기 지원) 및 보관 기간 만료 시 자동 정리.
- **주소록 (`contacts`)**: 개인/공용 연락처 관리, 검색 및 **CSV / Excel(`.xlsx`) / vCard(`.vcf`) 가져오기·내보내기**.
- **캘린더 (`calendar`)**: 일정 생성·반복·공유, **`.ics`(iCalendar) 가져오기·내보내기**, 일정 리마인더 알림, **한국 공휴일 자동 연동**.

### 5. 통합 시스템 관리자 콘솔 (`apps/console`, 포트 `9100`)
- **독립 관리자 웹 서비스**: 사용자 웹메일(`apps/web`)과 분리된 `SYSTEM_ADMIN` 전용 운영 콘솔(`POST /api/auth/admin/login`).
- **실시간 모니터링 대시보드 (`/dashboard`)**: CPU/메모리 사용률, 인바운드 큐 상태(대기/완료/실패), 사서함 캐시 히트율, 스팸 통계 실시간 시각화.
- **도메인·사용자·사서함·조직도 관리**:
  - 다중 도메인 등록 및 기본 도메인 지정 (`/domains`)
  - 계정 생성, 역할 할당(`SYSTEM_ADMIN`, `USER`), 사서함 할당량(Quota MB) 설정 (`/users`, `/mailboxes`)
  - 부서 계층 구조 및 **조직도 관리·동기화** (`/org`)
- **동적 시스템 설정 GUI (`/settings`)**: `APP_ENCRYPTION_KEY` 기반 **AES-256-GCM 암호화**를 통해 SMTP 릴레이, 작업자 동시성, 보안 정책 등 운영 설정을 DB에 안전하게 저장 및 즉시 반영.
- **보안·정책·감사 관리**:
  - 스팸 필터 규칙 설정 (`/spam-rules`) 및 격리함 관리 (`/quarantine`)
  - 공휴일 관리 (`/holidays`) 및 처리/감사 로그 조회 (`/logs`)
  - **엔터프라이즈 라이선스 관리 (`/license`)**: 라이선스 키 검증, 정원·만료일 조회 및 갱신.

### 6. 엔터프라이즈 라이선스 & TLS 인증서 자동화
- **전 서비스 라이선스 검증**: 비대칭키 서명 기반 라이선스 발급 도구(`tools/license-issuer`)를 제공하며, `apps/api`, `services/haraka`, `services/imap` 전반에서 라이선스 유효성 및 사용자 정원을 검증합니다.
- **TLS 인증서 만료 검사 및 자동 갱신 (`scripts/manage-tls-certs.js`)**: Haraka SMTP, IMAP Server, API Inbound SMTP용 SAN X.509 인증서의 만료일을 검사하고 일괄 생성/갱신합니다.

---

## 🛠 기술 스택 (Tech Stack)

- **언어 및 런타임**: Rust (Edition 2021, `apps/api`, `services/imap`), Node.js (v20.9+ 권장), TypeScript 5.x
- **모노레포 빌드 시스템**: Turborepo 2.x, Yarn Workspaces (v1.22+)
- **백엔드 프레임워크**: Axum 0.8, Tokio, SQLx (MySQL), `utoipa` (OpenAPI 3.0 / Swagger UI)
- **프론트엔드 프레임워크**: Next.js 16.x (App Router, Turbopack), React 19, Tailwind CSS, Quill, Lucide Icons, DOMPurify
- **데이터베이스 및 캐시**: MySQL 8.x, Redis 7.x (`redis` crate, 인바운드 큐 & IMAP IDLE Pub/Sub)
- **메일 엔진 & 보안/유틸 라이브러리**:
  - SMTP 수신 & MIME 파싱: Rust 네이티브 ESMTP 엔진, `mail-parser` (Tokio 비동기 워커)
  - SMTP 발송: `lettre` (Rust), `Haraka` (v3.4+)
  - IMAP 프로토콜: Rust 네이티브 IMAP4rev1 (`tokio`, `tokio-rustls`, `mail-parser`)
  - 암호화·파일·압축: `aes-gcm`, `rsa`, `zip` (Rust), `archiver`, `exceljs` (Node.js)

---

## 🚀 시작하기 (Getting Started)

### 1. 사전 요구사항 (Prerequisites)

- **Node.js**: v20.x 이상
- **Yarn**: v1.22.x
- **Rust / Cargo** *(선택 사항)*: `apps/api`, `services/imap` 소스 빌드 및 개발 시 필요
- **MySQL**: 8.0 이상 (기본 포트: `3306`)
- **Redis**: 6.x 이상 (기본 포트: `6379`)
- **ClamAV** *(선택 사항)*: 실시간 바이러스 검사 사용 시 `3310` 포트 연동 (최소 4GB RAM 권장)

### 2. 저장소 클론 및 패키지 설치

```bash
git clone <repository-url>
cd LE-Mail

# 모노레포 전체 의존성 설치
yarn install
```

### 3. 환경 변수 설정 (`.env`)

프로젝트 루트의 `.env.example`을 복사하여 `.env` 파일을 생성합니다.
초기 설치용 `.env`에는 인프라 연결 및 부트스트랩 필수 항목만 포함되며, 스마트호스트 릴레이·작업자 동시성 등 세부 운영 설정은 최초 기동 후 **관리자 웹 콘솔(`http://localhost:9100/settings`)**에서 GUI로 구성합니다.

```bash
cp .env.example .env
```

#### 주요 환경 변수 설정 항목 (`.env.example` 기준):
```ini
# 1. MySQL Database Connection (부트스트랩 필수)
DB_HOST=127.0.0.1
DB_PORT=3306
DB_USERNAME=lemail
DB_PASSWORD=your_mysql_password
DB_DATABASE=lemaildb

# 2. Redis Infrastructure Connection (작업 큐 & 캐시)
REDIS_HOST=127.0.0.1
REDIS_PORT=6379
REDIS_PASSWORD=your_redis_password

# 3. ClamAV Antivirus Daemon (저사양 환경 시 false 설정)
CLAMAV_HOST=127.0.0.1
CLAMAV_PORT=3310
CLAMAV_ENABLED=true
CLAMAV_TIMEOUT_MS=3000

# 4. Mail Services & IMAP/SMTP TLS Certificates (API SMTP / Haraka MTA / IMAP 공통)
IMAP_PORT=1143
IMAPS_PORT=1993
IMAP_STARTTLS=true
# MAIL_TLS_CERT=/opt/lemail/certs/fullchain.pem
# MAIL_TLS_KEY=/opt/lemail/certs/privkey.pem

# 5. Default System Administrator (최초 부트스트랩 시 1회 시딩)
DEFAULT_ADMIN_EMAIL=admin@lineedge.com
DEFAULT_ADMIN_PASSWORD=admin1234!
DEFAULT_ADMIN_NAME=시스템관리자

# 6. Security & Master Encryption Key
JWT_SECRET=lemail_super_secret_jwt_key_2026!
JWT_EXPIRES_IN=1d
# 32바이트(64자리 Hex) 마스터 대칭키 (비워두면 최초 실행 시 .encryption_key 자동 생성)
APP_ENCRYPTION_KEY=

# 7. Shared Disk Storage & License Paths
MAIL_SPOOL_DIR=/opt/lemail/mail-spool
MAIL_ARCHIVE_DIR=/opt/lemail/mail-archive
MAIL_ATTACHMENT_DIR=/opt/lemail/mail-attachments
LICENSE_FILE_PATH=/opt/lemail/license/lemail-license.lic
```

### 4. 데이터베이스 스키마 초기화

MySQL 데이터베이스에 필요한 테이블(`domain`, `mailbox`, `user`, `mail_message`, `mail_folder`, `user_mail`, `system_settings`, `contacts`, `calendar_events` 등)을 생성합니다. (`apps/api` 기동 시에도 `DatabaseModule`이 `syncDatabaseSchema()`를 자동 실행합니다.)

```bash
yarn --cwd apps/api schema:init
```

---

## 💻 실행 방법 (Running the Applications)

### 전체 서비스 동시 실행 (개발 모드)

Turborepo를 이용하여 API, Web, Console, Mobile, IMAP(v2 Rust 기본), Haraka 서비스를 한 번에 병렬로 실행합니다.

```bash
yarn dev          # IMAP v2 (Rust) 포함 전체 실행
yarn dev:v1       # IMAP v1 (Node.js) 포함 전체 실행
```

### 개별 서비스 실행

| 서비스 | 개발 모드 (Dev) | 프로덕션 모드 (Start) | 빌드 (Build) |
| :--- | :--- | :--- | :--- |
| **API Server** | `yarn api:dev` | `yarn --cwd apps/api start:prod` | `yarn api:build` |
| **Web Frontend** | `yarn web:dev` | `yarn --cwd apps/web start` | `yarn web:build` |
| **Admin Console** | `yarn console:dev` | `yarn --cwd apps/console start` | `yarn console:build` |
| **Mobile PWA** | `yarn mobile:dev` | `yarn --cwd apps/mobile start` | `yarn mobile:build` |
| **IMAP v1 (Node.js)** | `yarn imap:dev` | `yarn imap:start` | `yarn imap:build` |
| **IMAP v2 (Rust)** | `yarn imap:v2:dev` | `yarn imap:v2:start` | `yarn imap:v2:build` |
| **Haraka MTA** | `yarn haraka:dev` | `yarn haraka:start` | - |

---

## 🌐 서비스 접속 정보 (Default URLs)

| 서비스 | URL / 주소 | 설명 |
| :--- | :--- | :--- |
| **Webmail** | [http://localhost:9000](http://localhost:9000) | 데스크톱 웹메일 (사용자 전용) |
| **Admin Console** | [http://localhost:9100](http://localhost:9100) | 시스템 관리자(`SYSTEM_ADMIN`) 전용 운영 콘솔 |
| **Mobile Webmail (PWA)** | [http://localhost:9300](http://localhost:9300) | 모바일 최적화 웹메일 및 PWA 클라이언트 |
| **REST API Server** | [http://localhost:9200](http://localhost:9200) | 백엔드 API 서버 |
| **Swagger API Docs** | [http://localhost:9200/api/docs](http://localhost:9200/api/docs) | OpenAPI 3.0 대화형 API 명세서 |
| **ESMTP Inbound** | `localhost:2525` | 메일 수신 포트 |
| **Haraka Outbound** | `localhost:2526` | 내부 메일 발송 릴레이 |
| **IMAP Server** | `localhost:1143` (STARTTLS)<br>`localhost:1993` (IMAPS) | IMAP4 클라이언트 연동 포트 |

> **초기 관리자 계정**: `admin@lineedge.com` / `admin1234!` (부트스트랩 시 자동 생성)

---

## 🧪 테스트 및 운영 유틸리티 (Testing & Utilities)

### e2e 및 보안 테스트

```bash
# 전체 수신 파이프라인 (스풀링, Redis 큐, Tokio 워커 파싱, DB 저장) 검증
yarn test:pipeline

# SMTP 수신 및 연결 e2e 테스트
yarn test:smtp

# Open Relay 차단, 악성 요청, DoS 방어 등 프로덕션 보안 테스트
yarn test:security

# REST API 엔드포인트 동작 검증
yarn test:api

# 사용자 인증 및 권한(JWT) 검증
yarn test:users

# 엔터프라이즈 라이선스 서명·검증 및 보안 테스트
yarn test:license
```

### TLS 인증서 및 라이선스 관리 CLI

```bash
# TLS 인증서 만료일 점검 (Haraka, IMAP, API Inbound SMTP)
yarn certs:check

# TLS 인증서 일괄 발급/갱신 (SAN X.509)
yarn certs:renew

# 라이선스 서명 키 쌍 생성 및 환경별 라이선스 발급
yarn license:generate-keys
yarn license:issue:dev
yarn license:issue:prod
```

---

## 🏷️ 버전 관리 및 릴리즈 (Version & Release Management)

LEMail 모노레포는 **[standard-version](https://github.com/conventional-changelog/standard-version)**을 기반으로 **Semantic Versioning(SemVer)** 및 자동화된 변경 이력(`CHANGELOG.md`) 관리를 수행합니다.

### 1. 릴리즈 자동화 워크플로우

- **Conventional Commits 기반 분석**: Git 커밋 메시지 유형(`feat`, `fix`, `perf`, `refactor`, `chore`, `docs` 등)을 분석하여 버전을 자동으로 결정합니다.
- **모노레포 전체 버전 동기화**: 단일 릴리즈 명령으로 루트 `package.json`뿐만 아니라 `apps/api`, `apps/web`, `apps/console`, `apps/mobile`, `services/imap`, `services/haraka`, `packages/shared-types`의 버전이 일괄 갱신됩니다.
- **내부 의존성 및 Lockfile 자동 동기화 (`postbump`)**: 버전 범프 직후 `scripts/sync-workspace-deps.js`가 자동으로 실행되어 각 하위 패키지의 `@lemail/shared-types` 의존성 버전을 맞추고, `yarn install`을 통해 `yarn.lock` 트리를 동기화하여 릴리즈 커밋에 함께 스테이징합니다.
- **Git 커밋 및 태그 자동 생성**: `vX.Y.Z` 형식의 릴리즈 커밋과 Git 태그를 생성합니다.

### 2. 릴리즈 명령어

| 명령어 | 유형 | 설명 |
| :--- | :--- | :--- |
| `yarn release` | **자동 산정** | 커밋 히스토리를 분석하여 적절한 버전(Patch/Minor/Major)을 자동 판별 후 릴리즈 |
| `yarn release:patch` | **Patch (x.x.▲)** | 버그 수정, 핫픽스, 소규모 개선 릴리즈 (예: `1.2.1` ➔ `1.2.2`) |
| `yarn release:minor` | **Minor (x.▲.0)** | 하위 호환성을 유지하는 신규 기능 추가 릴리즈 (예: `1.1.0` ➔ `1.2.0`) |
| `yarn release:major` | **Major (▲.0.0)** | 하위 호환성을 깨는 중대한 아키텍처/API 변경 릴리즈 (예: `1.2.2` ➔ `2.0.0`) |
| `yarn release:dry` | **시뮬레이션** | 실제 커밋/태깅 없이 버전 번호 및 `CHANGELOG.md` 생성 결과를 미리 확인 (Dry-Run) |

### 3. 표준 릴리즈 절차

```bash
# 1. 작업 내용 커밋 완료 및 Git 작업 디렉터리 상태 확인
git status

# 2. 릴리즈 시뮬레이션 (버전 변경 및 CHANGELOG 내용 사전 검토)
yarn release:dry

# 3. 릴리즈 실행 (버전 범프, 의존성 동기화, CHANGELOG 생성, Git 태그 생성)
yarn release

# 4. 원격 저장소로 커밋 및 릴리즈 태그 푸시
git push --follow-tags origin main
```

---

## 📦 배포 패키지 생성 (Distribution Packaging)

LEMail은 엔터프라이즈 고객사 설치 및 운영 환경 배포를 위한 독립 배포 패키지(ZIP) 생성 스크립트(`scripts/package-dist.js`)를 제공합니다. `apps/api`와 `services/imap`은 Rust 네이티브 릴리즈 바이너리로 컴파일되어 별도의 JS 난독화 과정 없이 바이너리 형태로 패키징됩니다.

### 1. 배포 패키징 명령어

```bash
# 배포 패키지 생성 (기본: Linux용 Rust API + Rust IMAP 바이너리 및 프론트엔드 프로덕션 빌드 포함)
yarn package

# Windows용 Rust API + Rust IMAP 바이너리(.exe)도 함께 빌드·포함할 경우
yarn package --windows
# 또는:
yarn package:win
```

### 2. 배포 패키지 생성 순서 및 처리 과정

`yarn package`를 실행하면 다음 **5단계 파이프라인**이 자동으로 진행됩니다:

```
[1/5] 빌드 산출물 확인 및 프로덕션 컴파일
  ├── packages/shared-types: tsc 타입 빌드
  ├── apps/api: Rust 릴리즈 바이너리 빌드 (cargo build --release)
  ├── services/imap: Rust 릴리즈 바이너리 빌드 (cargo build --release)
  ├── apps/web: Next.js 16 프로덕션 최적화 빌드 (next build)
  ├── apps/console: Next.js 16 관리자 콘솔 프로덕션 빌드 (next build)
  └── apps/mobile: Next.js 16 모바일 PWA 프로덕션 빌드 (next build)
        │
        ▼
[2/5] bin 스테이징 디렉터리 초기화
  └── bin/lemail_v{version}_{date}/ 임시 디렉터리 준비
        │
        ▼
[3/5] 운영 배포 패키지 구성요소 복사 및 경량화
  ├── 루트: 운영 전용 package.json (dev 의존성 제거, pm2/start 실행 스크립트 구성) 및 yarn.lock
  ├── apps/api: bin/lemail-api(.exe), scripts/, license/, swagger.json, 운영용 package.json
  ├── apps/web: .next/ (cache 제외), public/, scripts/, next.config.mjs, 운영용 package.json
  ├── apps/console: .next/ (cache 제외), public/, scripts/, next.config.mjs, 운영용 package.json
  ├── apps/mobile: .next/ (cache 제외), public/, scripts/, next.config.mjs, 운영용 package.json
  ├── services/imap: bin/lemail-imap(.exe), keys/, 운영용 package.json
  ├── services/haraka: 플러그인 및 스크립트 .js 파일 인라인 난독화 적용 (불필요한 docs, README 제외)
  └── 공통 운영 파일: ecosystem.config.js (PM2 설정), .env.example, license_dev.lic, swagger.json, docs/
        │
        ▼
[4/5] 고압축 ZIP 아카이브 생성
  └── archiver (Zlib Level 9 최고 압축률) 기반 단일 ZIP 파일 생성
      산출물: bin/lemail_v{version}_{YYYYMMDD}.zip
        │
        ▼
[5/5] 패키징 검증 및 완료 안내
  └── 최종 압축 파일 크기(MB), 스테이징 디렉터리 및 아카이브 파일 경로 출력
```

### 3. 생성된 배포 패키지 구성 (`bin/` 디렉터리)

패키징이 완료되면 프로젝트 루트의 `bin/` 디렉터리에 산출물이 저장됩니다:

```
bin/
├── lemail_v1.5.8_20261130.zip              # 고객사 전달용 최종 압축 배포 파일
└── lemail_v1.5.8_20261130/                  # 압축 전 스테이징 폴더 (검증용)
    ├── package.json                        # 운영 전용 경량화 package.json
    ├── yarn.lock                           # 의존성 락파일
    ├── ecosystem.config.js                 # PM2 프로세스 매니저 설정 파일 (6개 서비스)
    ├── .env.example                        # 환경 변수 템플릿
    ├── license_dev.lic                     # 기본 라이선스 파일
    ├── swagger.json                        # REST API 명세서
    ├── docs/                               # 시스템 및 OS별 설치 가이드
    ├── packages/shared-types/              # 공용 타입 빌드 산출물
    ├── apps/
    │   ├── api/                            # Rust 백엔드 바이너리 (bin/, scripts/, package.json)
    │   ├── web/                            # 프로덕션 빌드 Next.js 16 웹메일 (.next/, public/)
    │   ├── console/                        # 프로덕션 빌드 Next.js 16 관리자 콘솔 (.next/, public/)
    │   └── mobile/                         # 프로덕션 빌드 Next.js 16 모바일 PWA (.next/, public/)
    └── services/
        ├── imap/                           # Rust IMAP4rev1 바이너리 (bin/, keys/, package.json)
        └── haraka/                         # 난독화된 Haraka MTA 엔진
```

### 4. 고객사/운영 서버 배포 및 서비스 기동 절차

운영 서버에서는 소스코드 빌드 과정(`yarn build`) 없이 압축 해제 후 운영 의존성만 설치하여 즉시 기동합니다:

```bash
# 1. 배포 패키지 압축 해제 (최상위 버전 폴더 없이 지정 디렉터리에 직접 해제됨)
mkdir -p /opt/lemail
unzip lemail_v1.2.2_20261114_obfuscated.zip -d /opt/lemail
cd /opt/lemail

# 2. 운영 전용 의존성 설치 (devDependencies 제외로 신속한 설치)
yarn install --production

# 3. 환경 변수 설정
cp .env.example .env
# vi .env (MySQL, Redis, ClamAV, 공유 디스크 경로 등 인프라 정보 입력)

# 4. PM2 프로세스 매니저로 전체 6개 서비스 백그라운드 기동 (권장)
#    (lemail-api 기동 시 DB 스키마 동기화 및 초기 관리자 시딩이 자동 수행됩니다)
pm2 start ecosystem.config.js
pm2 save
pm2 startup

# 또는 PM2 관리 명령어 활용
yarn pm2:status   # 전체 서비스 상태 확인 (api, web, console, mobile, imap, haraka)
yarn pm2:logs     # 실시간 통합 로그 확인
yarn pm2:restart  # 전체 서비스 재시작
```

---

## 📂 디렉터리 구조 상세 (Directory Tree)

```
LE-Mail/
├── apps/
│   ├── api/                      # Rust (Axum/Tokio/SQLx) 백엔드 & SMTP 엔진
│   │   ├── src/
│   │   │   ├── config/           # 환경설정 로드
│   │   │   ├── db/               # SQLx MySQL 연결 풀 및 자동 스키마 동기화
│   │   │   ├── middleware/       # JWT 인증, 라이선스 및 보안 미들웨어
│   │   │   ├── routes/           # REST API 라우터 (auth, mail, contacts, calendar, admin, ai 등)
│   │   │   ├── services/         # SMTP 수신, 워커 풀, 발송, 스팸, 백업, 라이선스, 시딩
│   │   │   └── main.rs
│   │   ├── Cargo.toml
│   │   └── Dockerfile.linux-build
│   ├── web/                      # Next.js 16 / React 19 데스크톱 웹메일
│   │   └── src/app/              # App Router (mail, login, offline)
│   ├── console/                  # Next.js 16 / React 19 시스템 관리자 콘솔 (포트 9100)
│   │   └── src/app/              # App Router ((console), login)
│   └── mobile/                   # Next.js 16 / React 19 모바일 전용 웹메일 & PWA
│       └── src/app/              # App Router (mail, login, offline, manifest.ts)
├── services/
│   ├── haraka/                   # Haraka 기반 아웃바운드 MTA (릴레이, 라이선스 체크)
│   │   ├── config/               # Haraka smtp, dns, log 설정
│   │   ├── plugins/              # 릴레이 라우팅 커스텀 플러그인
│   │   ├── license-checker.js    # 아웃바운드 라이선스 검증기
│   │   └── index.js
│   ├── imap/                     # IMAP4rev1 독립 마이크로서비스 (Node.js v1)
│   │   ├── src/
│   │   │   ├── handlers/         # AUTH, FOLDER, MESSAGE, APPEND 핸들러
│   │   │   ├── protocol/         # IMAP 응답 및 상태 상수
│   │   │   ├── server/           # TCP/TLS 소켓 서버 및 세션 상태 머신
│   │   │   └── services/         # DB, 라이선스 및 Redis Pub/Sub(IDLE 푸시) 연동
│   └── imap/                     # IMAP4rev1 독립 마이크로서비스 (Rust: tokio + sqlx)
│       ├── src/                  # Rust 소스 (handlers, protocol, server, services)
│       └── scripts/              # 크로스 플랫폼 Cargo 빌드/실행 헬퍼
├── packages/
│   └── shared-types/             # 모노레포 공용 TypeScript 타입 정의
├── scripts/
│   ├── manage-tls-certs.js       # SAN X.509 TLS 인증서 점검 및 자동 갱신
│   ├── package-dist.js           # 난독화 및 표준 배포 ZIP 패키징 스크립트
│   └── sync-workspace-deps.js    # 릴리즈 시 워크스페이스 내부 의존성 동기화
├── tools/
│   └── license-issuer/           # 엔터프라이즈 라이선스 키 생성 및 발급 CLI
├── docs/                         # 시스템 용량 산정, HA 구성, OS별 설치 가이드, 사내 게시판 기획/UX 명세(`board-spec.md`, `board-ux-design.md`)
├── ecosystem.config.js           # PM2 6개 서비스 통합 운영 설정 (USE_IMAP_V2 지원)
├── CHANGELOG.md                  # standard-version 자동 생성 변경 이력
└── package.json                  # 모노레포 루트 패키지 설정
```

---

## 📋 사내 게시판 (LEMail Board)

- **사용자 화면 (`apps/desk`)**: `/board` (필독 공지·전체 최신글·북마크), `/board/[boardId]` (목록·말머리·검색·임시저장함), `/board/[boardId]/new`·`edit` (`QuillEditor` 리치 에디터·인라인 이미지·드래그앤드롭 멀티 첨부), `/board/[boardId]/[postId]` (1인 1회 조회수·필독 읽음 확인·열람 현황·2단계 댓글/대댓글·반응·신고·AI 3줄 요약)
- **관리자 화면 (`apps/console`)**: `/boards`에서 게시판 생성·수정·정렬·보관 및 **전사(`tenant`)·부서(`department`, 하위 부서 포함 옵션)·개별 사용자(`user`)** 단위 `read`/`write`/`manage` 권한 관리, 신고/블라인드 처리, `/billing`에서 `board` 서비스 스토리지 사용량 확인
- **백엔드 API (`apps/api`)**: `/api/boards/*`, `/api/admin/boards/*` (OpenAPI `/api/docs` 등록, 테넌트 통합 스토리지 `service_code="board"` 쿼터 403 차단 및 사용량 증감, 비동기 웹 푸시 알림 연동)
- **상세 문서**: [사내 게시판 정책 명세서](docs/board-spec.md) · [사내 게시판 UX/UI 설계서](docs/board-ux-design.md)

---

## ☁️ 기업용 클라우드 드라이브 (LEMail Drive)

- **사용자 화면 (`apps/drive`, 포트 `9600`)**: 내 드라이브·팀 드라이브·최근 항목·공유된 항목·즐겨찾기·휴지통, 격자/목록 보기, 브레드크럼 탐색, 다중 선택 및 우클릭 컨텍스트 메뉴, 드래그앤드롭 청크 분할 업로드 진행률 큐, 인라인 미리보기 모달(이미지·PDF·동영상/오디오 HTTP Range·텍스트/코드), 외부 공개 링크(`/s/[token]`)
- **관리자 화면 (`apps/console`, `/drive`)**: 테넌트 드라이브 사용량 요약 및 사용자별 개별 용량 상한 지정·해제, `/billing`에서 `drive` 서비스 스토리지 사용량 확인
- **백엔드 API (`apps/api`)**: `/api/drive/*`, `/api/admin/drive/*`, `/api/public/drive/*` (LocalFs/S3 멀티파트 업로드, 테넌트 통합 스토리지 `service_code="drive"` + 사용자별 `drive_quota_bytes` 이중 검증, 30일 휴지통 자동 파기 스케줄러, OpenAPI `/api/docs` 등록)
- **개발·배포 명령**: `yarn drive:dev` (9600), `yarn drive:build`, `yarn package` (배포 패키지에 `apps/drive` 포함)

---

## 🔒 라이선스 (License)

This project is proprietary and confidential.
Copyright © LineEdge. All rights reserved.
