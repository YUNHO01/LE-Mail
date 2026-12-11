import { test, expect } from '@playwright/test';

const API_URL = (process.env.E2E_API_URL || 'http://127.0.0.1:9200').replace(/\/$/, '');
const CONSOLE_URL = (process.env.E2E_CONSOLE_URL || 'http://127.0.0.1:9100').replace(/\/$/, '');
const DESK_URL = (process.env.E2E_DESK_URL || 'http://127.0.0.1:9500').replace(/\/$/, '');
const ADMIN_EMAIL =
  process.env.FACILITY_E2E_ADMIN_EMAIL || process.env.BOARD_E2E_ADMIN_EMAIL || '';
const ADMIN_PASSWORD =
  process.env.FACILITY_E2E_ADMIN_PASSWORD || process.env.BOARD_E2E_ADMIN_PASSWORD || '';
const USER_EMAIL = process.env.FACILITY_E2E_USER_EMAIL || process.env.TEST_USER_EMAIL || '';
const USER_PASSWORD = process.env.FACILITY_E2E_USER_PASSWORD || process.env.TEST_USER_PASS || '';

test.describe('사내 시설예약(LEMail Facility Booking) E2E 검증', () => {
  test.skip(
    !ADMIN_EMAIL || !ADMIN_PASSWORD,
    'FACILITY_E2E_ADMIN_EMAIL 및 FACILITY_E2E_ADMIN_PASSWORD(또는 BOARD_E2E_ADMIN_*) 환경변수가 설정된 환경에서 실행됩니다.',
  );

  test('Console 그룹/즉시선점·승인제 시설 생성 → Desk 즉시 선점 → Desk 승인제 신청 및 반려(사유 필수)/승인 → Console 통합 조회 및 관리자 직권 취소', async ({
    request,
    page,
  }) => {
    // 1. 관리자 로그인
    const adminLoginRes = await request.post(`${API_URL}/api/auth/admin/login`, {
      data: { email: ADMIN_EMAIL, password: ADMIN_PASSWORD },
    });
    expect(adminLoginRes.ok()).toBeTruthy();
    const adminLoginJson = await adminLoginRes.json();
    const adminToken: string = adminLoginJson.access_token || adminLoginJson.accessToken || '';
    const adminHeaders = adminToken ? { Authorization: `Bearer ${adminToken}` } : {};
    const adminUserId: string = adminLoginJson.user?.id || '';
    expect(adminUserId).toBeTruthy();

    // 선택적 일반 사용자 로그인 (없으면 관리자 토큰으로 신청/검증)
    let userHeaders = adminHeaders;
    if (USER_EMAIL && USER_PASSWORD) {
      const userLoginRes = await request.post(`${API_URL}/api/auth/login`, {
        data: { email: USER_EMAIL, password: USER_PASSWORD },
      });
      if (userLoginRes.ok()) {
        const userLoginJson = await userLoginRes.json();
        const userToken: string = userLoginJson.access_token || userLoginJson.accessToken || '';
        if (userToken) {
          userHeaders = { Authorization: `Bearer ${userToken}` };
        }
      }
    }

    const suffix = Date.now();
    let groupId = '';
    let autoFacilityId = '';
    let manualFacilityId = '';

    try {
      // 2. Console 시설 그룹 생성
      const createGroupRes = await request.post(`${API_URL}/api/admin/facility-groups`, {
        headers: adminHeaders,
        data: {
          name: `E2E 테스트 그룹 ${suffix}`,
          description: 'Playwright 시설예약 E2E 자동 검증 그룹',
          icon: 'building',
          color: '#0071E3',
          isActive: true,
        },
      });
      expect(createGroupRes.status()).toBe(201);
      const group = await createGroupRes.json();
      groupId = group.id;

      // 3-1. 즉시 선점(INSTANT) 시설 생성
      const createAutoRes = await request.post(`${API_URL}/api/admin/facilities`, {
        headers: adminHeaders,
        data: {
          groupId,
          name: `E2E 즉시선점 회의실 ${suffix}`,
          code: `AUTO-${suffix}`,
          location: '본관 3층',
          capacity: 8,
          status: 'ACTIVE',
          approvalPolicy: 'INSTANT',
          maxAdvanceDays: 30,
          maxDurationMinutes: 240,
          allowRecurring: true,
          operatingStartTime: '08:00',
          operatingEndTime: '22:00',
        },
      });
      expect(createAutoRes.status()).toBe(201);
      const autoFacility = await createAutoRes.json();
      autoFacilityId = autoFacility.id;

      // 3-2. 승인제(APPROVAL) 시설 생성 (담당자 지정)
      const createManualRes = await request.post(`${API_URL}/api/admin/facilities`, {
        headers: adminHeaders,
        data: {
          groupId,
          name: `E2E 승인제 대강당 ${suffix}`,
          code: `MAN-${suffix}`,
          location: '별관 1층',
          capacity: 50,
          status: 'ACTIVE',
          approvalPolicy: 'APPROVAL',
          maxAdvanceDays: 30,
          maxDurationMinutes: 240,
          allowRecurring: false,
          operatingStartTime: '08:00',
          operatingEndTime: '22:00',
          managers: [{ userId: adminUserId, receiveNotifications: true }],
        },
      });
      expect(createManualRes.status()).toBe(201);
      const manualFacility = await createManualRes.json();
      manualFacilityId = manualFacility.id;

      // 내일 오전 10:00 ~ 11:00, 11:00 ~ 12:00 슬롯 계산 (Asia/Seoul 기준 미래 시각)
      const tomorrow = new Date(Date.now() + 24 * 60 * 60 * 1000);
      const yyyy = tomorrow.getUTCFullYear();
      const mm = String(tomorrow.getUTCMonth() + 1).padStart(2, '0');
      const dd = String(tomorrow.getUTCDate()).padStart(2, '0');
      const slot1Start = `${yyyy}-${mm}-${dd}T10:00:00+09:00`;
      const slot1End = `${yyyy}-${mm}-${dd}T11:00:00+09:00`;
      const slot2Start = `${yyyy}-${mm}-${dd}T13:00:00+09:00`;
      const slot2End = `${yyyy}-${mm}-${dd}T14:00:00+09:00`;

      // 4. Desk 즉시 선점 예약 생성 및 동시간대 중복 차단 확인
      const autoBookingRes = await request.post(`${API_URL}/api/desk/facility-bookings`, {
        headers: userHeaders,
        data: {
          facilityId: autoFacilityId,
          title: `E2E 즉시선점 회의 ${suffix}`,
          purpose: '주간 스프린트 리뷰',
          attendeeCount: 4,
          startAt: slot1Start,
          endAt: slot1End,
          timezone: 'Asia/Seoul',
        },
      });
      expect(autoBookingRes.status()).toBe(201);
      const autoBookingJson = await autoBookingRes.json();
      const autoBookingId: string = autoBookingJson.booking.id;
      expect(autoBookingJson.booking.status).toBe('APPROVED');

      // 동일 시간대 중복 선점 시 409 Conflict 확인
      const dupBookingRes = await request.post(`${API_URL}/api/desk/facility-bookings`, {
        headers: userHeaders,
        data: {
          facilityId: autoFacilityId,
          title: `E2E 중복선점 시도 ${suffix}`,
          startAt: slot1Start,
          endAt: slot1End,
          timezone: 'Asia/Seoul',
        },
      });
      expect(dupBookingRes.status()).toBe(409);

      // 5-1. Desk 승인제 신청 → 사유 없는 반려 거부(400) → 사유 포함 반려(REJECTED)
      const pendingForRejectRes = await request.post(`${API_URL}/api/desk/facility-bookings`, {
        headers: userHeaders,
        data: {
          facilityId: manualFacilityId,
          title: `E2E 승인제 반려 대상 ${suffix}`,
          purpose: '외부 세미나',
          attendeeCount: 20,
          startAt: slot1Start,
          endAt: slot1End,
          timezone: 'Asia/Seoul',
        },
      });
      expect(pendingForRejectRes.status()).toBe(201);
      const pendingForReject = (await pendingForRejectRes.json()).booking;
      expect(pendingForReject.status).toBe('PENDING');

      const emptyRejectRes = await request.post(
        `${API_URL}/api/desk/facility-bookings/${pendingForReject.id}/reject`,
        {
          headers: adminHeaders,
          data: { rejectReason: '   ' },
        },
      );
      expect(emptyRejectRes.status()).toBe(400);

      const rejectRes = await request.post(
        `${API_URL}/api/desk/facility-bookings/${pendingForReject.id}/reject`,
        {
          headers: adminHeaders,
          data: { rejectReason: '시설 점검 일정과 겹쳐 반려합니다.' },
        },
      );
      expect(rejectRes.ok()).toBeTruthy();
      const rejectedBooking = await rejectRes.json();
      expect(rejectedBooking.status).toBe('REJECTED');

      // 5-2. Desk 승인제 재신청 → 담당자 승인(APPROVED)
      const pendingForApproveRes = await request.post(`${API_URL}/api/desk/facility-bookings`, {
        headers: userHeaders,
        data: {
          facilityId: manualFacilityId,
          title: `E2E 승인제 승인 대상 ${suffix}`,
          purpose: '타운홀 미팅',
          attendeeCount: 30,
          startAt: slot2Start,
          endAt: slot2End,
          timezone: 'Asia/Seoul',
        },
      });
      expect(pendingForApproveRes.status()).toBe(201);
      const pendingForApprove = (await pendingForApproveRes.json()).booking;
      expect(pendingForApprove.status).toBe('PENDING');

      const approveRes = await request.post(
        `${API_URL}/api/desk/facility-bookings/${pendingForApprove.id}/approve`,
        {
          headers: adminHeaders,
          data: { note: '승인 완료되었습니다.' },
        },
      );
      expect(approveRes.ok()).toBeTruthy();
      const approvedManualBooking = await approveRes.json();
      expect(approvedManualBooking.status).toBe('APPROVED');

      // 6. Console 통합 조회 및 관리자 직권 취소(CANCELLED)
      const adminListRes = await request.get(
        `${API_URL}/api/admin/facility-bookings?groupId=${encodeURIComponent(groupId)}&pageSize=50`,
        { headers: adminHeaders },
      );
      expect(adminListRes.ok()).toBeTruthy();
      const adminListJson = await adminListRes.json();
      const ids = (adminListJson.items || []).map((b: { id: string }) => b.id);
      expect(ids).toContain(autoBookingId);
      expect(ids).toContain(pendingForReject.id);
      expect(ids).toContain(pendingForApprove.id);

      const forceCancelRes = await request.post(
        `${API_URL}/api/admin/facility-bookings/${autoBookingId}/cancel`,
        {
          headers: adminHeaders,
          data: { cancelReason: '긴급 시설 보수로 관리자 직권 취소합니다.' },
        },
      );
      expect(forceCancelRes.ok()).toBeTruthy();
      const forceCancelled = await forceCancelRes.json();
      expect(forceCancelled.status).toBe('CANCELLED');

      // 7. Console /facilities 및 Desk /booking 페이지 렌더링 확인
      await page.goto(`${CONSOLE_URL}/facilities`);
      await expect(page).toHaveURL(/\/(facilities|login)/);

      await page.goto(`${DESK_URL}/booking`);
      await expect(page).toHaveURL(/\/(booking|login)/);
    } finally {
      if (autoFacilityId) {
        await request.delete(`${API_URL}/api/admin/facilities/${autoFacilityId}`, {
          headers: adminHeaders,
        });
      }
      if (manualFacilityId) {
        await request.delete(`${API_URL}/api/admin/facilities/${manualFacilityId}`, {
          headers: adminHeaders,
        });
      }
      if (groupId) {
        await request.delete(`${API_URL}/api/admin/facility-groups/${groupId}`, {
          headers: adminHeaders,
        });
      }
    }
  });
});
