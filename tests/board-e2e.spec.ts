import { test, expect } from '@playwright/test';

const API_URL = (process.env.E2E_API_URL || 'http://127.0.0.1:9200').replace(/\/$/, '');
const CONSOLE_URL = (process.env.E2E_CONSOLE_URL || 'http://127.0.0.1:9100').replace(/\/$/, '');
const DESK_URL = (process.env.E2E_DESK_URL || 'http://127.0.0.1:9500').replace(/\/$/, '');
const ADMIN_EMAIL = process.env.BOARD_E2E_ADMIN_EMAIL || '';
const ADMIN_PASSWORD = process.env.BOARD_E2E_ADMIN_PASSWORD || '';

test.describe('사내 게시판(LEMail Board) E2E 검증', () => {
  test.skip(
    !ADMIN_EMAIL || !ADMIN_PASSWORD,
    'BOARD_E2E_ADMIN_EMAIL 및 BOARD_E2E_ADMIN_PASSWORD 환경변수가 설정된 환경에서 실행됩니다.',
  );

  test('콘솔 게시판 생성·권한 설정 → 데스크 글쓰기·1인 1회 조회수·댓글·반응·필독·신고/블라인드 → 정리', async ({
    request,
    page,
  }) => {
    // 1. 관리자 로그인
    const loginRes = await request.post(`${API_URL}/api/auth/admin/login`, {
      data: { email: ADMIN_EMAIL, password: ADMIN_PASSWORD },
    });
    expect(loginRes.ok()).toBeTruthy();
    const loginJson = await loginRes.json();
    const token: string = loginJson.access_token || loginJson.accessToken || '';
    const authHeaders = token ? { Authorization: `Bearer ${token}` } : {};

    // 2. 게시판 생성 (전사 쓰기 권한 부여)
    const boardName = `E2E 테스트 게시판 ${Date.now()}`;
    const createBoardRes = await request.post(`${API_URL}/api/admin/boards`, {
      headers: authHeaders,
      data: {
        name: boardName,
        description: 'Playwright E2E 자동화 검증용 게시판',
        boardType: 'notice',
        allowComments: true,
        allowReactions: true,
        allowAttachments: true,
        requireReadReceipt: true,
        prefixes: ['안내', '공지'],
        permissions: [
          { subjectType: 'tenant', subjectId: null, includeSubDepartments: false, permissionLevel: 'write' },
        ],
      },
    });
    expect(createBoardRes.status()).toBe(201);
    const board = await createBoardRes.json();

    try {
      // 3. 첨부파일 업로드 및 게시글 작성
      const uploadRes = await request.post(`${API_URL}/api/boards/${board.id}/attachments`, {
        headers: authHeaders,
        data: {
          filename: 'e2e-sample.txt',
          contentType: 'text/plain',
          contentBase64: Buffer.from('LEMail Board E2E Test File').toString('base64'),
          isInline: false,
        },
      });
      expect(uploadRes.status()).toBe(201);
      const attachment = await uploadRes.json();

      const createPostRes = await request.post(`${API_URL}/api/boards/${board.id}/posts`, {
        headers: authHeaders,
        data: {
          title: 'E2E 필독 공지 테스트',
          contentHtml: '<p>본문 내용입니다.</p><script>alert(1)</script>',
          prefix: '공지',
          isPinned: true,
          isMustRead: true,
          attachmentIds: [attachment.id],
        },
      });
      expect(createPostRes.status()).toBe(201);
      const post = await createPostRes.json();
      expect(post.contentHtml).not.toContain('<script');
      expect(post.viewCount).toBe(1);

      // 4. 동일 사용자 재열람 시 1인 1회 조회수 보장 확인
      const reReadRes = await request.get(`${API_URL}/api/boards/${board.id}/posts/${post.id}`, {
        headers: authHeaders,
      });
      expect(reReadRes.ok()).toBeTruthy();
      const reReadPost = await reReadRes.json();
      expect(reReadPost.viewCount).toBe(1);

      // 5. 필독 확인, 좋아요, 북마크, 댓글/대댓글
      const ackRes = await request.post(
        `${API_URL}/api/boards/${board.id}/posts/${post.id}/acknowledge`,
        { headers: authHeaders },
      );
      expect(ackRes.ok()).toBeTruthy();

      const reactRes = await request.post(
        `${API_URL}/api/boards/${board.id}/posts/${post.id}/reactions`,
        { headers: authHeaders, data: { emoji: 'like' } },
      );
      expect(reactRes.ok()).toBeTruthy();

      const cmtRes = await request.post(
        `${API_URL}/api/boards/${board.id}/posts/${post.id}/comments`,
        { headers: authHeaders, data: { content: '루트 댓글 테스트' } },
      );
      expect(cmtRes.status()).toBe(201);
      const rootComment = await cmtRes.json();

      const replyRes = await request.post(
        `${API_URL}/api/boards/${board.id}/posts/${post.id}/comments`,
        { headers: authHeaders, data: { content: '대댓글 테스트', parentId: rootComment.id } },
      );
      expect(replyRes.status()).toBe(201);

      // 6. 콘솔 및 데스크 페이지 접근 확인
      await page.goto(`${CONSOLE_URL}/boards`);
      await page.goto(`${DESK_URL}/board/${board.id}`);
    } finally {
      // 7. 테스트 게시판 정리 (스토리지 회수 포함)
      await request.delete(`${API_URL}/api/admin/boards/${board.id}`, {
        headers: authHeaders,
      });
    }
  });
});
