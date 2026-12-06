'use strict';

const http = require('http');
const https = require('https');

let cachedStatus = null;
let lastCheckTime = 0;
let refreshInFlight = false;
const CACHE_TTL_MS = 30 * 1000; // 30초 TTL 캐시

function getApiBaseUrl() {
  return (
    process.env.INTERNAL_API_URL ||
    process.env.API_URL ||
    'http://127.0.0.1:9200'
  ).replace(/\/$/, '');
}

/**
 * 중앙 API 서버를 통해 DB 기반 RSA-SHA256 라이선스 상태 조회 (무상태 컨테이너/ECS 지원)
 */
function fetchApiStatus(callback) {
  const targetUrl = `${getApiBaseUrl()}/api/license/public`;
  const client = targetUrl.startsWith('https://') ? https : http;

  const req = client.get(targetUrl, { timeout: 2000 }, (res) => {
    let rawData = '';
    res.on('data', (chunk) => {
      rawData += chunk;
    });
    res.on('end', () => {
      if (res.statusCode && res.statusCode >= 400) {
        return callback(new Error(`API HTTP ${res.statusCode}`));
      }
      try {
        const parsed = JSON.parse(rawData);
        callback(null, parsed);
      } catch (e) {
        callback(e);
      }
    });
  });

  req.on('error', (err) => {
    callback(err);
  });

  req.on('timeout', () => {
    req.destroy();
    callback(new Error('API request timeout'));
  });
}

function triggerRefresh() {
  if (refreshInFlight) return;
  refreshInFlight = true;
  fetchApiStatus((err, apiStatus) => {
    refreshInFlight = false;
    lastCheckTime = Date.now();
    if (!err && apiStatus && typeof apiStatus.isValid === 'boolean') {
      cachedStatus = {
        isValid: apiStatus.isValid,
        organizationName: apiStatus.brandName || 'LEMail',
        maxUsers: null,
        message: apiStatus.isValid
          ? '정상 인증된 정품 LEMail 라이선스입니다.'
          : '유효한 라이선스가 없거나 만료/초과되었습니다.',
      };
    }
  });
}

/**
 * 동기/캐시된 라이선스 상태 검사 (Haraka 훅에서 호출)
 */
function checkLicenseSync(forceRefresh = false) {
  if (String(process.env.DEPLOYMENT_MODE || '').toLowerCase() === 'saas') {
    return {
      isValid: true,
      licenseId: 'SAAS_MODE',
      organizationName: 'SaaS Multi-Tenant',
      maxUsers: null,
      message: 'SaaS 멀티테넌트 모드로 동작 중입니다.',
    };
  }

  const now = Date.now();
  if (!cachedStatus) {
    cachedStatus = {
      isValid: true,
      organizationName: 'Pending API License Check',
      maxUsers: null,
      message: 'API 서버와 라이선스 상태를 동기화 중입니다.',
    };
    triggerRefresh();
    return cachedStatus;
  }

  if (forceRefresh || now - lastCheckTime >= CACHE_TTL_MS) {
    triggerRefresh();
  }

  return cachedStatus;
}

module.exports = {
  checkLicenseSync,
};
