import type { FormFieldKeyGroup } from '@lemail/shared-types';

export const CUSTOM_FIELD_KEY_VALUE = '__CUSTOM__';

/**
 * 확장 가능한 데이터 식별 키(fieldKey) 기본 정보 레지스트리
 * - 향후 기본 정보 항목 추가 시 해당 그룹의 items 배열에 추가합니다.
 * - 전자결재 기안 실행 시 fieldKey prefix(company.*, user.*, doc.*)를 기준으로 자동 값 주입에 활용됩니다.
 */
export const FORM_FIELD_KEY_GROUPS: FormFieldKeyGroup[] = [
  {
    groupId: 'company',
    groupLabel: '회사 정보 (자동 바인딩)',
    items: [
      { key: 'company.name', label: '회사명 (company.name)' },
      { key: 'company.nameEn', label: '영문 회사명 (company.nameEn)' },
      { key: 'company.ceoName', label: '대표자명 (company.ceoName)' },
      { key: 'company.businessNumber', label: '사업자등록번호 (company.businessNumber)' },
      { key: 'company.phone', label: '대표전화 (company.phone)' },
      { key: 'company.address', label: '회사 주소 (company.address)' },
    ],
  },
  {
    groupId: 'user',
    groupLabel: '사용자 정보 (자동 바인딩)',
    items: [
      { key: 'user.name', label: '기안자 성명 (user.name)' },
      { key: 'user.email', label: '기안자 이메일 (user.email)' },
      { key: 'user.employeeId', label: '사번 (user.employeeId)' },
      { key: 'user.departmentName', label: '소속 부서명 (user.departmentName)' },
      { key: 'user.position', label: '직급 (user.position)' },
      { key: 'user.jobTitle', label: '직책 (user.jobTitle)' },
      { key: 'user.phone', label: '연락처 (user.phone)' },
    ],
  },
  {
    groupId: 'document',
    groupLabel: '문서 공통',
    items: [
      { key: 'doc.today', label: '작성일자 (doc.today)' },
      { key: 'doc.title', label: '문서 제목 (doc.title)' },
      { key: 'doc.receiver', label: '수신 (doc.receiver)' },
      { key: 'doc.via', label: '경유 (doc.via)' },
      { key: 'doc.body', label: '본문 (doc.body)' },
    ],
  },
];

const ALL_PRESET_KEYS = new Set(
  FORM_FIELD_KEY_GROUPS.flatMap((g) => g.items.map((item) => item.key)),
);

export function isPresetFieldKey(key: string | undefined | null): boolean {
  if (!key) return false;
  return ALL_PRESET_KEYS.has(key);
}
