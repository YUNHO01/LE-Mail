export const UserRole = {
  PLATFORM_ADMIN: 'PLATFORM_ADMIN',
  TENANT_ADMIN: 'TENANT_ADMIN',
  SYSTEM_ADMIN: 'SYSTEM_ADMIN',
  USER: 'USER',
} as const;
export type UserRole = (typeof UserRole)[keyof typeof UserRole];

export const DeploymentMode = {
  ONPREM: 'ONPREM',
  SAAS: 'SAAS',
} as const;
export type DeploymentMode = (typeof DeploymentMode)[keyof typeof DeploymentMode];

export const TenantStatus = {
  ACTIVE: 'ACTIVE',
  SUSPENDED: 'SUSPENDED',
  PENDING: 'PENDING',
  DELETED: 'DELETED',
} as const;
export type TenantStatus = (typeof TenantStatus)[keyof typeof TenantStatus];

export interface TenantDto {
  id: string;
  slug: string;
  name: string;
  status: TenantStatus;
  deploymentMode: DeploymentMode;
  ownerUserId?: string | null;
  createdAt: string;
  updatedAt: string;
}

export interface PlanDto {
  id: string;
  code: string;
  name: string;
  maxUsers: number | null;
  storageLimitTotalBytes: number | null;
  storageLimitPerUserBytes: number | null;
  mcpMonthlyLimit: number;
  features: Record<string, boolean>;
  isPublic: boolean;
}

export interface TenantSubscriptionDto {
  id: string;
  tenantId: string;
  planId: string;
  status: 'ACTIVE' | 'TRIAL' | 'PAST_DUE' | 'CANCELED' | 'EXPIRED';
  billingCycle: 'FREE' | 'MONTHLY' | 'ANNUAL' | 'CUSTOM';
  seatCount: number;
  startedAt?: string | null;
  expiresAt?: string | null;
}

export interface TenantUsageCounterDto {
  tenantId: string;
  activeUserCount: number;
  storageUsedBytes: number;
  mcpMonthKey: string;
  mcpCallCount: number;
  updatedAt: string;
}

export const Direction = {
  INBOUND: 'INBOUND',
  OUTBOUND: 'OUTBOUND',
} as const;
export type Direction = (typeof Direction)[keyof typeof Direction];

export const MailStatus = {
  QUEUED: 'QUEUED',
  PROCESSED: 'PROCESSED',
  FAILED: 'FAILED',
  QUARANTINED: 'QUARANTINED',
} as const;
export type MailStatus = (typeof MailStatus)[keyof typeof MailStatus];

export const SpfResult = {
  PASS: 'PASS',
  FAIL: 'FAIL',
  SOFTFAIL: 'SOFTFAIL',
  NEUTRAL: 'NEUTRAL',
  NONE: 'NONE',
} as const;
export type SpfResult = (typeof SpfResult)[keyof typeof SpfResult];

export const DkimResult = {
  PASS: 'PASS',
  FAIL: 'FAIL',
  NONE: 'NONE',
} as const;
export type DkimResult = (typeof DkimResult)[keyof typeof DkimResult];

export const DmarcResult = {
  PASS: 'PASS',
  FAIL: 'FAIL',
  NONE: 'NONE',
} as const;
export type DmarcResult = (typeof DmarcResult)[keyof typeof DmarcResult];

export const RecipientType = {
  TO: 'TO',
  CC: 'CC',
  BCC: 'BCC',
} as const;
export type RecipientType = (typeof RecipientType)[keyof typeof RecipientType];

export const FolderType = {
  INBOX: 'INBOX',
  SENT: 'SENT',
  DRAFTS: 'DRAFTS',
  SPAM: 'SPAM',
  TRASH: 'TRASH',
  CUSTOM: 'CUSTOM',
} as const;
export type FolderType = (typeof FolderType)[keyof typeof FolderType];

export interface MailFolderDto {
  id: string;
  userId: string;
  parentId: string | null;
  name: string;
  type: FolderType;
  sortOrder: number;
  isSystem: boolean;
  uidvalidity?: number;
  uidnext?: number;
  createdAt: string;
  updatedAt: string;
  unreadCount?: number;
  totalCount?: number;
  children?: MailFolderDto[];
}

export interface CreateMailFolderDto {
  name: string;
  parentId?: string | null;
  sortOrder?: number;
}

export interface UpdateMailFolderDto {
  name?: string;
  parentId?: string | null;
  sortOrder?: number;
}

export interface MoveMailDto {
  targetFolderId: string;
}

export type OrgSyncSource = 'LOCAL' | 'AMS';
export type EmploymentStatus = 'ACTIVE' | 'ON_LEAVE' | 'RESIGNED';
export type OrgSyncType = 'FULL' | 'INCREMENTAL' | 'WEBHOOK';
export type OrgSyncStatus = 'RUNNING' | 'SUCCESS' | 'PARTIAL' | 'FAILED';

export interface DepartmentDto {
  id: string;
  code: string | null;
  amsDeptId: string | null;
  parentId: string | null;
  name: string;
  depth: number;
  path: string | null;
  sortOrder: number;
  managerEmployeeId: string | null;
  source: OrgSyncSource;
  isActive: boolean;
  isRoot?: boolean;
  lastSyncedAt: string | null;
  createdAt: string;
  updatedAt: string;
}

export type RankPresetType = 'GENERAL' | 'PUBLIC_RESEARCH' | 'MANUFACTURING';

export interface OrgRankDto {
  id: string;
  level: number;
  name: string;
  code: string;
  description: string | null;
  createdAt: string;
  updatedAt: string;
}

export interface CreateOrgRankDto {
  level: number;
  name: string;
  code: string;
  description?: string | null;
}

export interface UpdateOrgRankDto {
  level?: number;
  name?: string;
  code?: string;
  description?: string | null;
}

export interface OrgTitleDto {
  id: string;
  sortOrder: number;
  name: string;
  description: string | null;
  createdAt: string;
  updatedAt: string;
}

export interface CreateOrgTitleDto {
  sortOrder: number;
  name: string;
  description?: string | null;
}

export interface UpdateOrgTitleDto {
  sortOrder?: number;
  name?: string;
  description?: string | null;
}

export interface BulkDeleteIdsDto {
  ids: string[];
}

export interface UserDto {
  id: string;
  tenantId?: string | null;
  tenantName?: string | null;
  email: string;
  name: string;
  role: UserRole;
  isActive: boolean;
  mailboxQuotaMb: number;
  usedBytes?: number;
  usedMb?: number;
  usagePercent?: number;
  messageCount?: number;
  tenantStorageUsedBytes?: number;
  tenantStorageLimitBytes?: number | null;
  tenantStorageUsagePercent?: number | null;
  tenantStorageMode?: 'TOTAL' | 'PER_USER' | 'UNLIMITED' | string;
  preferredLanguage: string;
  timezone: string;
  employeeId: string | null;
  amsUserId?: string | null;
  departmentId?: string | null;
  departmentName?: string | null;
  position?: string | null;
  jobTitle?: string | null;
  phone?: string | null;
  mobile?: string | null;
  syncSource?: OrgSyncSource;
  employmentStatus?: EmploymentStatus;
  hireDate?: string | null;
  resignedAt?: string | null;
  lastSyncedAt?: string | null;
  lastLoginAt: string | null;
  useSignature?: boolean;
  signatureHtml?: string | null;
  createdAt: string;
  updatedAt: string;
}

export interface UserStorageUsageDto {
  quotaMb: number;
  usedBytes: number;
  usedMb: number;
  usagePercent: number;
  messageCount: number;
  freeMb: number;
}

export interface CreateUserDto {
  email: string;
  name: string;
  password: string;
  role?: UserRole;
  mailboxQuotaMb?: number;
  preferredLanguage?: string;
  timezone?: string;
  employeeId?: string | null;
  departmentId?: string | null;
  position?: string | null;
  jobTitle?: string | null;
  phone?: string | null;
  mobile?: string | null;
  employmentStatus?: EmploymentStatus;
}

export interface UpdateUserDto {
  name?: string;
  password?: string;
  role?: UserRole;
  isActive?: boolean;
  mailboxQuotaMb?: number;
  preferredLanguage?: string;
  timezone?: string;
  employeeId?: string | null;
  departmentId?: string | null;
  position?: string | null;
  jobTitle?: string | null;
  phone?: string | null;
  mobile?: string | null;
  employmentStatus?: EmploymentStatus;
}

export interface LoginResponseDto {
  accessToken: string;
  user: UserDto;
}

export interface PasskeyCredentialDto {
  id: string;
  credentialId: string;
  deviceName: string;
  lastUsedAt: string | null;
  createdAt: string;
}

export interface WebAuthnRegisterOptionsResponseDto {
  challenge: string;
  rp: {
    name: string;
    id: string;
  };
  user: {
    id: string;
    name: string;
    displayName: string;
  };
  pubKeyCredParams: Array<{ type: 'public-key'; alg: number }>;
  timeout: number;
  attestation: 'none';
  authenticatorSelection: {
    authenticatorAttachment?: 'platform';
    residentKey?: 'preferred' | 'required';
    userVerification: 'required' | 'preferred';
  };
  excludeCredentials: Array<{ id: string; type: 'public-key' }>;
}

export interface WebAuthnLoginOptionsResponseDto {
  challengeToken: string;
  challenge: string;
  rpId: string;
  timeout: number;
  userVerification: 'required' | 'preferred';
  allowCredentials: Array<{ id: string; type: 'public-key'; transports?: string[] }>;
}

export interface MailboxDto {
  id: string;
  email: string;
  domain: string;
  isActive: boolean;
  createdAt: string;
}

export interface DomainDto {
  id: string;
  name: string;
  isActive: boolean;
  isDefault: boolean;
  description: string | null;
  createdAt: string;
  updatedAt: string;
  mailboxCount?: number;
  dkimSelector?: string | null;
  dkimPublicKey?: string | null;
}

export interface CreateDomainDto {
  name: string;
  description?: string;
  isDefault?: boolean;
  isActive?: boolean;
}

export interface UpdateDomainDto {
  description?: string;
  isDefault?: boolean;
  isActive?: boolean;
}

export interface MailRecipientDto {
  id: string;
  messageId: string;
  type: RecipientType;
  address: string;
  name?: string;
}

export interface MailAttachmentDto {
  id: string;
  messageId: string;
  filename: string;
  contentType: string;
  sizeBytes: string;
  storagePath: string;
}

export interface MailMessageDto {
  id: string;
  direction: Direction;
  messageId: string | null;
  sender: string;
  senderName?: string;
  subject: string | null;
  rawFilePath: string;
  spfResult: SpfResult;
  dkimResult: DkimResult;
  dmarcResult: DmarcResult;
  status: MailStatus;
  spamScore?: number;
  spamReasons?: string[];
  failureReason?: string | null;
  createdAt: string;
  folderId?: string;
  folderType?: FolderType;
  uid?: number;
  isRead?: boolean;
  isSeen?: boolean;
  isNew?: boolean;
  isStarred?: boolean;
  isDeleted?: boolean;
  isAnswered?: boolean;
  isForwarded?: boolean;
  isDraft?: boolean;
  isSecure?: boolean;
  isImportant?: boolean;
  recipients?: MailRecipientDto[];
  attachments?: MailAttachmentDto[];
  body?: {
    text: string | null;
    html: string | null;
  };
}

export interface QueueCounts {
  waiting: number;
  active: number;
  completed: number;
  failed: number;
  delayed: number;
}

export interface ImapStatsDto {
  activeConnections: number;
  maxConnections: number;
  isHealthy: boolean;
}

export interface TodayMailStatsDto {
  todayTotal: number;
  todayProcessed: number;
  todayFailed: number;
  todayInboundTotal?: number;
  todayInboundFailed?: number;
  todayOutboundTotal?: number;
  todayOutboundFailed?: number;
  todayQuarantined?: number;
  todaySpamBlocked?: number;
  todaySpamRate?: number;
}

export interface ClamavHealthStatusDto {
  enabled: boolean;
  isHealthy: boolean;
  host: string;
  port: number;
  version?: string;
  latencyMs?: number;
  errorMessage?: string;
  checkedAt?: string;
}

export interface SpamPolicyConfigDto {
  spamScoreThreshold: number;
  quarantineScoreThreshold: number;
  outboundRateLimitMinute: number;
  outboundRateLimitDay: number;
  quarantineRetentionDays: number;
  clamavEnabled: boolean;
  clamavHost?: string;
  clamavPort?: number;
  clamavTimeoutMs?: number;
  bayesianEnabled: boolean;
  autoLockAbuseEnabled: boolean;
}

export interface SystemOverviewDto {
  uptimeSeconds: number;
  memory: {
    rssMb: number;
    heapUsedMb: number;
    heapTotalMb: number;
  };
  queue: {
    queueName: string;
    isPaused: boolean;
    counts: QueueCounts;
  };
  imap: ImapStatsDto;
  clamav?: ClamavHealthStatusDto;
  todayMails: TodayMailStatsDto;
  mailSummary: {
    totalMails?: number;
    processedMails?: number;
    failedMails?: number;
    activeMailboxes: number;
  };
  spamSecurity?: {
    totalQuarantined: number;
    todayQuarantined: number;
    todaySpamBlocked: number;
    spamBlockRate: number;
  };
}

export interface SendMailAttachmentDto {
  id?: string;
  filename: string;
  contentType: string;
  sizeBytes: number;
  storagePath?: string;
}

export interface SendMailDto {
  to: string[];
  cc?: string[];
  bcc?: string[];
  subject: string;
  bodyText?: string;
  bodyHtml: string;
  attachments?: SendMailAttachmentDto[];
  isSecure?: boolean;
  securityPassword?: string;
  isImportant?: boolean;
  replyToMailId?: string;
  forwardFromMailId?: string;
}

export interface SaveDraftDto {
  to?: string[];
  cc?: string[];
  bcc?: string[];
  subject?: string;
  bodyText?: string;
  bodyHtml?: string;
  draftId?: string;
}

export interface SendMailResponseDto {
  success: boolean;
  messageId: string;
  mailId: string;
  failureReason?: string | null;
}

export interface RetryMailResponseDto {
  success: boolean;
  mailId: string;
  messageId?: string | null;
  status: MailStatus;
  spamScore?: number;
  spamReasons?: string[];
  failureReason?: string | null;
}

export interface BulkRetryResponseDto {
  total: number;
  succeeded: number;
  failed: number;
  results: {
    mailId: string;
    success: boolean;
    failureReason?: string | null;
  }[];
}

export const SettingCategory = {
  SERVER: 'SERVER',
  SMTP_INBOUND: 'SMTP_INBOUND',
  SMTP_OUTBOUND: 'SMTP_OUTBOUND',
  AUTH: 'AUTH',
  INFRA: 'INFRA',
  AI: 'AI',
} as const;
export type SettingCategory = (typeof SettingCategory)[keyof typeof SettingCategory];

export const RestartLevel = {
  NONE: 'NONE',
  SOFT: 'SOFT',
  HARD: 'HARD',
} as const;
export type RestartLevel = (typeof RestartLevel)[keyof typeof RestartLevel];

export const TargetModule = {
  NONE: 'NONE',
  SMTP_INGESTION: 'SMTP_INGESTION',
  HARAKA: 'HARAKA',
  API_SERVER: 'API_SERVER',
  IMAP: 'IMAP',
} as const;
export type TargetModule = (typeof TargetModule)[keyof typeof TargetModule];

export interface SystemSettingItemDto {
  id: string;
  category: SettingCategory;
  key: string;
  value: string | null;
  valueType: 'string' | 'number' | 'boolean' | 'json';
  isEncrypted: boolean;
  isSecret: boolean;
  restartRequired: RestartLevel;
  targetModule: TargetModule;
  description: string | null;
  updatedBy?: string | null;
  createdAt: string;
  updatedAt: string;
}

export interface StepSettingsDto {
  step: number;
  category: SettingCategory;
  categoryLabel: string;
  settings: Record<string, any>;
}

export interface SaveStepSettingsResponseDto {
  success: boolean;
  message: string;
  step: number;
  category: SettingCategory;
  requiresRestart: boolean;
  restartLevel: RestartLevel;
  targetModules: TargetModule[];
  changedKeys: string[];
}

// ----------------------------------------------------
// Spam Rule Types
// ----------------------------------------------------

export const SpamRuleType = {
  WHITELIST: 'WHITELIST',
  BLACKLIST: 'BLACKLIST',
} as const;
export type SpamRuleType = (typeof SpamRuleType)[keyof typeof SpamRuleType];

export const SpamRuleTargetType = {
  EMAIL: 'EMAIL',
  DOMAIN: 'DOMAIN',
  IP: 'IP',
} as const;
export type SpamRuleTargetType =
  (typeof SpamRuleTargetType)[keyof typeof SpamRuleTargetType];

export interface SpamRuleDto {
  id: string;
  userId: string | null;
  type: SpamRuleType;
  targetType: SpamRuleTargetType;
  pattern: string;
  reason?: string | null;
  createdAt: string;
  updatedAt: string;
}

export interface CreateSpamRuleDto {
  type: SpamRuleType;
  targetType: SpamRuleTargetType;
  pattern: string;
  reason?: string;
  isGlobal?: boolean;
}

export interface ReportSpamResponseDto {
  success: boolean;
  message: string;
  rule?: SpamRuleDto;
}

export interface QuarantineItemDto {
  id: string;
  sender: string;
  subject: string | null;
  spamScore: number;
  spamReasons: string[];
  spfResult: SpfResult;
  dkimResult: DkimResult;
  dmarcResult: DmarcResult;
  status: MailStatus;
  recipients: string[];
  createdAt: string;
}

export interface ReleaseMailResponseDto {
  success: boolean;
  message: string;
  releasedTo: string[];
}

// ----------------------------------------------------
// License Types
// ----------------------------------------------------

export interface LicensePayload {
  licenseId: string;
  product: string;
  productCode?: string;
  organizationName: string;
  maxUsers: number;
  registerExpiresAt?: string | null;
  expiresAt: string | null;
  isUnlimited: boolean;
  issuedAt: string;
  features?: string[];
}

export interface LicenseFileContent {
  version: string;
  product?: string;
  algorithm: string;
  payload: LicensePayload;
  signature: string;
}

export interface SystemLicenseInfo {
  isValid: boolean;
  licenseId?: string;
  product?: string;
  organizationName?: string;
  maxUsers?: number;
  currentUsers?: number;
  expiresAt?: string | null;
  isUnlimited?: boolean;
  isExpired?: boolean;
  daysRemaining?: number | null;
  issuedAt?: string;
  registeredAt?: string;
  fileIntegrityMatched?: boolean;
  message?: string;
}

export interface RegisterLicenseDto {
  licenseContent: string;
}

export const DEFAULT_BRAND_NAME = '가장자리 LEMail';

export function formatBrandName(
  license?: (Pick<SystemLicenseInfo, 'isValid' | 'organizationName'> & { brandName?: string }) | null,
): string {
  if (license?.brandName?.trim()) {
    return license.brandName.trim();
  }
  const orgName = license?.organizationName?.trim();
  if (license?.isValid && orgName) {
    return `${orgName} LEMail`;
  }
  return DEFAULT_BRAND_NAME;
}

// ==========================================
// User Preferences & Signature Types
// ==========================================
export interface UserSignatureDto {
  useSignature: boolean;
  signatureHtml: string | null;
}

export interface UpdateUserSignatureDto {
  useSignature: boolean;
  signatureHtml?: string | null;
}

// ==========================================
// Mailbox Backup Types
// ==========================================
export const BackupStatus = {
  PENDING: 'PENDING',
  PROCESSING: 'PROCESSING',
  COMPLETED: 'COMPLETED',
  FAILED: 'FAILED',
  EXPIRED: 'EXPIRED',
} as const;
export type BackupStatus = (typeof BackupStatus)[keyof typeof BackupStatus];

export interface MailBackupDto {
  id: string;
  userId: string;
  folderId: string | null;
  folderName: string;
  status: BackupStatus;
  totalCount: number;
  fileSizeBytes: number;
  downloadToken?: string;
  downloadUrl?: string;
  errorMessage?: string | null;
  expiresAt: string;
  createdAt: string;
}

export interface RequestMailBackupDto {
  folderId?: string | null;
  folderIds?: string[];
}

export interface ChangePasswordDto {
  currentPassword: string;
  newPassword: string;
  confirmPassword?: string;
}

// ==========================================
// Contact & Address Book Types
// ==========================================
export interface ContactGroupDto {
  id: string;
  userId: string;
  name: string;
  color?: string;
  sortOrder: number;
  contactCount?: number;
  createdAt: string;
  updatedAt: string;
}

export interface CreateContactGroupDto {
  name: string;
  color?: string;
  sortOrder?: number;
}

export interface UpdateContactGroupDto {
  name?: string;
  color?: string;
  sortOrder?: number;
}

export interface ContactDto {
  id: string;
  userId: string;
  groupId: string | null;
  groupName?: string | null;
  name: string;
  email: string | null;
  phone?: string | null;
  company?: string | null;
  department?: string | null;
  position?: string | null;
  companyPhone?: string | null;
  companyFax?: string | null;
  mobileCountryCode?: string | null;
  birthday?: string | null;
  postalCode?: string | null;
  address?: string | null;
  addressDetail?: string | null;
  websiteUrl?: string | null;
  memo?: string | null;
  isStarred: boolean;
  createdAt: string;
  updatedAt: string;
}

export interface CreateContactDto {
  name: string;
  email?: string | null;
  groupId?: string | null;
  phone?: string | null;
  company?: string | null;
  department?: string | null;
  position?: string | null;
  companyPhone?: string | null;
  companyFax?: string | null;
  mobileCountryCode?: string | null;
  birthday?: string | null;
  postalCode?: string | null;
  address?: string | null;
  addressDetail?: string | null;
  websiteUrl?: string | null;
  memo?: string | null;
  isStarred?: boolean;
}

export interface UpdateContactDto {
  name?: string;
  email?: string | null;
  groupId?: string | null;
  phone?: string | null;
  company?: string | null;
  department?: string | null;
  position?: string | null;
  companyPhone?: string | null;
  companyFax?: string | null;
  mobileCountryCode?: string | null;
  birthday?: string | null;
  postalCode?: string | null;
  address?: string | null;
  addressDetail?: string | null;
  websiteUrl?: string | null;
  memo?: string | null;
  isStarred?: boolean;
}

export type DuplicateContactAction = 'SKIP' | 'OVERWRITE' | 'KEEP_BOTH';

export interface ImportContactsResultDto {
  total: number;
  imported: number;
  skipped: number;
  errors: string[];
}

export interface ContactSearchResultDto {
  id: string;
  name: string;
  email: string;
  phone?: string | null;
  company?: string | null;
  department?: string | null;
  position?: string | null;
  source: 'CONTACT' | 'SYSTEM_USER';
}

export interface CheckContactEmailsRequestDto {
  emails: string[];
}

export interface ContactEmailStatusDto {
  email: string;
  inContacts: boolean;
  isCompanyUser: boolean;
  isSelf: boolean;
  contactId?: string | null;
}

export interface CheckContactEmailsResponseDto {
  statuses: Record<string, ContactEmailStatusDto>;
}

// ==========================================
// Calendar & Event Types
// ==========================================
export type CalendarType = 'PERSONAL' | 'SHARED' | 'HOLIDAY';

export interface CalendarDto {
  id: string;
  userId: string;
  ownerName?: string | null;
  name: string;
  color: string;
  type: CalendarType;
  isDefault: boolean;
  isVisible: boolean;
  sortOrder: number;
  createdAt: string;
  updatedAt: string;
}

export interface CreateCalendarDto {
  name: string;
  color?: string;
  type?: 'PERSONAL' | 'SHARED';
  isVisible?: boolean;
  sortOrder?: number;
}

export interface UpdateCalendarDto {
  name?: string;
  color?: string;
  type?: 'PERSONAL' | 'SHARED';
  isVisible?: boolean;
  sortOrder?: number;
}

export interface CalendarAttendeeDto {
  id?: string;
  email: string;
  name?: string | null;
  rsvpStatus: 'PENDING' | 'ACCEPTED' | 'DECLINED' | 'TENTATIVE';
}

export interface CreateCalendarAttendeeDto {
  email: string;
  name?: string | null;
}

export interface CalendarEventDto {
  id: string;
  calendarId: string;
  calendarName?: string;
  calendarColor?: string;
  userId: string;
  title: string;
  description?: string | null;
  location?: string | null;
  startAt: string;
  endAt: string;
  isAllDay: boolean;
  timezone: string;
  rrule?: string | null;
  recurrenceEndAt?: string | null;
  reminderMinutesBefore?: number | null;
  reminderChannel?: NotificationChannel;
  sourceMailId?: string | null;
  attendees?: CalendarAttendeeDto[];
  isRecurringInstance?: boolean;
  isReadOnly?: boolean;
  createdAt: string;
  updatedAt: string;
}

export type HolidaySource = 'SEED' | 'KASI_API' | 'ICS_IMPORT' | 'ADMIN_MANUAL';

export interface SystemHolidayDto {
  id: string;
  holidayDate: string; // YYYY-MM-DD
  year: number;
  name: string;
  isSubstitute: boolean;
  source: HolidaySource;
  isActive: boolean;
  createdAt: string;
  updatedAt: string;
}

export interface CreateHolidayDto {
  holidayDate: string;
  name: string;
  isSubstitute?: boolean;
  isActive?: boolean;
}

export interface UpdateHolidayDto {
  holidayDate?: string;
  name?: string;
  isSubstitute?: boolean;
  isActive?: boolean;
}

export interface HolidaySyncSettingsDto {
  autoSyncEnabled: boolean;
  hasKasiApiKey?: boolean;
  kasiApiKey: string;
  icsFeedUrl: string;
  lastSyncedAt: string | null;
  lastSyncStatus: string | null;
}

export interface HolidaySyncResultDto {
  syncedYears: number[];
  upserted: number;
  skippedManual: number;
  source: 'KASI_API' | 'ICS_IMPORT' | 'SEED';
  syncedAt: string;
}

export interface CreateCalendarEventDto {
  calendarId?: string;
  title: string;
  description?: string | null;
  location?: string | null;
  startAt: string;
  endAt: string;
  isAllDay?: boolean;
  timezone?: string;
  rrule?: string | null;
  recurrenceEndAt?: string | null;
  reminderMinutesBefore?: number | null;
  reminderChannel?: NotificationChannel;
  sourceMailId?: string | null;
  facilityId?: string | null;
  attendees?: CreateCalendarAttendeeDto[];
}

export interface UpdateCalendarEventDto {
  calendarId?: string;
  title?: string;
  description?: string | null;
  location?: string | null;
  startAt?: string;
  endAt?: string;
  isAllDay?: boolean;
  timezone?: string;
  rrule?: string | null;
  recurrenceEndAt?: string | null;
  reminderMinutesBefore?: number | null;
  reminderChannel?: NotificationChannel;
  attendees?: CreateCalendarAttendeeDto[];
}

// ----------------------------------------------------
// AI Support Types
// ----------------------------------------------------

export const AiProvider = {
  OPENAI: 'OPENAI',
  GEMINI: 'GEMINI',
  ANTHROPIC: 'ANTHROPIC',
  CUSTOM: 'CUSTOM',
} as const;
export type AiProvider = (typeof AiProvider)[keyof typeof AiProvider];

export const AiResponseTone = {
  PROFESSIONAL: 'PROFESSIONAL',
  FRIENDLY: 'FRIENDLY',
  CONCISE: 'CONCISE',
} as const;
export type AiResponseTone = (typeof AiResponseTone)[keyof typeof AiResponseTone];

export interface AiPolicyDto {
  personalExternalAiEnabled: boolean;
  imageAnalysisEnabled: boolean;
  allowedProviders: AiProvider[];
  maxContextChars: number;
}

export interface UserAiSettingsDto {
  isEnabled: boolean;
  provider: AiProvider;
  model: string;
  hasApiKey: boolean;
  maskedApiKey: string | null;
  customBaseUrl: string | null;
  responseTone: AiResponseTone;
  preferredLanguage: string;
  autoSummarizeOnRead: boolean;
}

export interface UpdateUserAiSettingsDto {
  isEnabled: boolean;
  provider: AiProvider;
  model: string;
  apiKey?: string;
  clearApiKey?: boolean;
  customBaseUrl?: string | null;
  responseTone?: AiResponseTone;
  preferredLanguage?: string;
  autoSummarizeOnRead?: boolean;
}

export interface TestAiConnectionDto {
  provider: AiProvider;
  model: string;
  apiKey?: string;
  customBaseUrl?: string | null;
}

export interface TestAiConnectionResultDto {
  success: boolean;
  message: string;
  latencyMs?: number;
}

export interface AiMailSummaryResultDto {
  summary: string;
  actionItems: string[];
  keyDates?: string[];
  extractedContact?: AiParsedContactDto | null;
  extractedCalendar?: AiParsedCalendarEventDto | null;
  extractedDeskTask?: AiParsedDeskTaskDto | null;
  cached?: boolean;
  summarizedAt?: string;
}

export interface AiMailDraftResultDto {
  subject?: string;
  body: string;
}

export interface AiParsedContactDto {
  name?: string | null;
  email?: string | null;
  company?: string | null;
  department?: string | null;
  jobTitle?: string | null;
  phone?: string | null;
  mobile?: string | null;
  address?: string | null;
  websiteUrl?: string | null;
  memo?: string | null;
}

export interface AiParsedCalendarEventDto {
  title: string;
  description?: string | null;
  location?: string | null;
  startAt: string;
  endAt: string;
  isAllDay?: boolean;
}

export interface AiImageAnalysisResultDto {
  description: string;
  extractedText?: string | null;
  detectedContact?: AiParsedContactDto | null;
}

export interface AiParsedDeskTaskDto {
  title: string;
  notes?: string | null;
  priority?: 'none' | 'low' | 'medium' | 'high' | 'urgent';
  dueDate?: string | null;
}

export enum McpApiKeyScope {
  MCP_READ = 'mcp:read',
  MCP_WRITE = 'mcp:write',
}

export interface IntegrationApiKeyItem {
  id: string;
  userId: string;
  name: string;
  description: string | null;
  keyPrefix: string;
  scopes: McpApiKeyScope[];
  isActive: boolean;
  expiresAt: string | null;
  lastUsedAt: string | null;
  createdAt: string;
  updatedAt: string;
}

export interface CreateIntegrationApiKeyRequest {
  name: string;
  description?: string;
  scopes: McpApiKeyScope[];
  expiresAt?: string;
}

export interface CreateIntegrationApiKeyResponse extends IntegrationApiKeyItem {
  rawKey: string;
}

// ==========================================
// Web Push Notification Types
// ==========================================
export interface PushSubscriptionKeys {
  p256dh: string;
  auth: string;
}

export interface RegisterPushSubscriptionDto {
  endpoint: string;
  keys: PushSubscriptionKeys;
  deviceLabel?: string;
}

export interface PushSubscriptionItem {
  id: string;
  endpoint: string;
  deviceLabel: string | null;
  userAgent: string | null;
  lastUsedAt: string | null;
  createdAt: string;
}

export type NotificationChannel = 'EMAIL' | 'PUSH' | 'BOTH';

export interface UpdatePushSettingsDto {
  pushEnabled?: boolean;
  pushPreviewEnabled?: boolean;
  calendarNotifyChannel?: NotificationChannel;
}

export interface PushSettingsResponse {
  pushEnabled: boolean;
  pushPreviewEnabled: boolean;
  calendarNotifyChannel?: NotificationChannel;
  subscriptions: PushSubscriptionItem[];
}

export interface VapidPublicKeyResponse {
  publicKey: string;
}

export interface WebPushNotificationPayload {
  title: string;
  body: string;
  messageId?: string;
  folderId?: string;
  url?: string;
  tag?: string;
  icon?: string;
  badge?: string;
}

export interface SendPushToUsersDto {
  targetUserIds?: string[];
  targetEmails?: string[];
  targetNames?: string[];
  recipients?: string[];
  title: string;
  body: string;
  url?: string;
  icon?: string;
  badge?: string;
  tag?: string;
}

export interface SendPushResultItem {
  identifier: string;
  userId: string | null;
  email: string | null;
  name: string | null;
  sent: number;
  failed: number;
  status: 'sent' | 'skipped' | 'failed';
  reason: string | null;
}

export interface SendPushResponse {
  success: boolean;
  totalTargets: number;
  sent: number;
  failed: number;
  results: SendPushResultItem[];
}



// ============================================================================
// Desk / Kanban Types (@lemail/desk)
// ============================================================================

export type DeskProjectVisibility = 'private' | 'department' | 'tenant';
export type DeskProjectRole = 'owner' | 'member' | 'viewer';
export type DeskTaskStatus = 'backlog' | 'todo' | 'doing' | 'review' | 'blocked' | 'done';
export type DeskTaskKind = string;
export type DeskPriority = 'none' | 'low' | 'medium' | 'high' | 'urgent';
export type DeskThemeMode = 'auto' | 'light' | 'dark';
export type DeskPinKind = 'task' | 'cycle' | 'module';

export interface DeskProjectDto {
  id: string;
  tenantId: string;
  name: string;
  projectKey: string;
  notes: string;
  visibility: DeskProjectVisibility;
  departmentId: string | null;
  ownerId: string;
  nextNumber: number;
  icon: string;
  color: string;
  themeColors: string[];
  themeMode: DeskThemeMode;
  themeIntensity: number;
  themeGrain: number;
  archived: boolean;
  sortOrder: number;
  createdAt: string;
  updatedAt: string;
  myRole?: DeskProjectRole;
  isFavorite?: boolean;
  isHidden?: boolean;
  totalTasks?: number;
  doneTasks?: number;
  progressPct?: number;
}

export interface UpdateDeskProjectPreferenceDto {
  isFavorite?: boolean;
  isHidden?: boolean;
}

export interface DeskProjectMemberDto {
  id: string;
  projectId: string;
  userId: string;
  userName?: string;
  userEmail?: string;
  role: DeskProjectRole;
  createdAt: string;
}

export interface DeskLaneDto {
  id: string;
  projectId: string;
  name: string;
  status: DeskTaskStatus;
  sortOrder: number;
}

export interface DeskModuleDto {
  id: string;
  projectId: string;
  name: string;
  description: string;
  sortOrder: number;
}

export interface DeskCycleDto {
  id: string;
  projectId: string;
  name: string;
  startDate: string;
  endDate: string;
  sortOrder: number;
}

export interface DeskLabelDto {
  id: string;
  projectId: string;
  name: string;
  color: string;
  sortOrder: number;
}

export interface DeskTaskKindDto {
  id: string;
  projectId: string;
  code: string;
  name: string;
  color: string;
  isDefault: boolean;
  sortOrder: number;
}

export interface DeskTaskDto {
  id: string;
  tenantId: string;
  projectId: string;
  projectKey?: string;
  laneId: string;
  taskNumber: number;
  title: string;
  notes: string;
  status: DeskTaskStatus;
  priority: DeskPriority;
  kind: DeskTaskKind;
  dueDate: string | null;
  moduleId: string | null;
  cycleId: string | null;
  sourceMailId: string | null;
  createdBy: string;
  sortOrder: number;
  labelIds: string[];
  assigneeIds: string[];
  createdAt: string;
  updatedAt: string;
  completedAt: string | null;
  archivedAt: string | null;
  hasOpenBlockers?: boolean;
  openBlockerCount?: number;
  attachmentCount?: number;
}

export interface DeskTaskCommentDto {
  id: string;
  taskId: string;
  userId: string;
  userName?: string;
  content: string;
  mentions: string[];
  createdAt: string;
  updatedAt: string;
}

export interface DeskTaskAttachmentDto {
  id: string;
  tenantId: string;
  taskId: string;
  uploadedBy: string;
  fileName: string;
  contentType: string;
  fileSize: number;
  createdAt: string;
}

export interface DeskProjectAttachmentDto extends DeskTaskAttachmentDto {
  taskNumber: number;
  taskTitle: string;
  taskStatus: DeskTaskStatus;
  taskArchivedAt: string | null;
  uploadedByName?: string | null;
}

export interface DeskTaskRelationItemDto {
  id: string;
  sourceTaskId: string;
  targetTaskId: string;
  relationType: 'blocks' | 'relates_to' | string;
  relatedTaskId: string;
  relatedProjectKey?: string | null;
  relatedTaskNumber: number;
  relatedTitle: string;
  relatedStatus: DeskTaskStatus;
  relatedArchived: boolean;
  createdAt: string;
}

export interface DeskTaskRelationsSummaryDto {
  blocking: DeskTaskRelationItemDto[];
  blockedBy: DeskTaskRelationItemDto[];
  relatesTo: DeskTaskRelationItemDto[];
  hasOpenBlockers: boolean;
  openBlockerCount: number;
}

export interface DeskProjectMetricsDto {
  projectId: string;
  totalTasks: number;
  doneTasks: number;
  statusCounts: Record<DeskTaskStatus, number>;
  totalDoingSeconds: number;
  totalReviewSeconds: number;
  totalBlockedSeconds: number;
  avgCycleTimeSeconds: number;
  avgReviewTimeSeconds: number;
  avgBlockedTimeSeconds: number;
  avgLeadTimeSeconds: number;
}

export interface DeskProjectBlockerRefDto {
  taskId: string;
  projectKey: string;
  taskNumber: number;
  title: string;
  status: DeskTaskStatus;
}

export interface DeskProjectBlockedTaskDto {
  taskId: string;
  projectKey: string;
  taskNumber: number;
  title: string;
  status: DeskTaskStatus;
  blockers: DeskProjectBlockerRefDto[];
}

export interface DeskProjectTopBlockerDto {
  taskId: string;
  projectKey: string;
  taskNumber: number;
  title: string;
  status: DeskTaskStatus;
  blockedCount: number;
}

export interface DeskProjectRelationsSummaryDto {
  projectId: string;
  blockedTaskCount: number;
  totalActiveBlockEdges: number;
  blockedTasks: DeskProjectBlockedTaskDto[];
  topBlockers: DeskProjectTopBlockerDto[];
}

export interface DeskProjectWorkflowEdgeDto {
  id: string;
  sourceTaskId: string;
  targetTaskId: string;
  relationType: 'blocks' | 'relates_to';
}

export interface DeskProjectWorkflowDto {
  projectId: string;
  edges: DeskProjectWorkflowEdgeDto[];
}

export interface DeskTaskChangeDto {
  id: string;
  taskId: string;
  actorUserId: string;
  actorUserName?: string;
  field: string;
  oldValue: string;
  newValue: string;
  createdAt: string;
}

export interface DeskPinDto {
  id: string;
  userId: string;
  projectId: string;
  kind: DeskPinKind;
  itemId: string;
  sortOrder: number;
}

export interface DeskHomeResponse {
  overdue: DeskTaskDto[];
  dueThisWeek: DeskTaskDto[];
  inProgress: DeskTaskDto[];
  myAssigned: DeskTaskDto[];
}

export interface DeskSseEvent {
  type:
    | 'task.created'
    | 'task.updated'
    | 'task.moved'
    | 'task.archived'
    | 'comment.created'
    | 'lane.updated';
  projectId: string;
  taskId?: string;
  actorUserId: string;
  timestamp: string;
}

// ==========================================
// Internal Bulletin Board (LEMail Board) Types
// ==========================================
export type BoardType = 'notice' | 'general' | 'qna' | 'anonymous';
export type BoardPermissionSubjectType = 'tenant' | 'department' | 'user';
export type BoardPermissionLevel = 'read' | 'write' | 'manage';
export type BoardReportStatus = 'pending' | 'blinded' | 'dismissed' | 'restored';

export interface BoardPermissionDto {
  id: string;
  tenantId: string;
  boardId: string;
  subjectType: BoardPermissionSubjectType;
  subjectId: string | null;
  subjectName?: string | null;
  includeSubDepartments: boolean;
  permissionLevel: BoardPermissionLevel;
  createdAt: string;
  updatedAt: string;
}

export interface BoardPermissionRuleInput {
  subjectType: BoardPermissionSubjectType;
  subjectId?: string | null;
  includeSubDepartments?: boolean;
  permissionLevel: BoardPermissionLevel;
}

export interface BoardDto {
  id: string;
  tenantId: string;
  name: string;
  slug?: string | null;
  description?: string | null;
  boardType: BoardType;
  icon: string;
  color: string;
  allowComments: boolean;
  allowReactions: boolean;
  allowAttachments: boolean;
  maxAttachmentSizeMb: number;
  allowAnonymous: boolean;
  requireReadReceipt: boolean;
  allowPin: boolean;
  prefixes: string[];
  sortOrder: number;
  isArchived: boolean;
  createdBy?: string | null;
  createdAt: string;
  updatedAt: string;
}

export interface BoardWithMyPermissionDto extends BoardDto {
  myPermission: BoardPermissionLevel;
  postCount?: number;
  unreadMustReadCount?: number;
}

export interface AdminBoardDto extends BoardDto {
  postCount: number;
  permissionCount: number;
  permissions?: BoardPermissionDto[];
}

export interface CreateBoardDto {
  name: string;
  slug?: string | null;
  description?: string | null;
  boardType?: BoardType;
  icon?: string;
  color?: string;
  allowComments?: boolean;
  allowReactions?: boolean;
  allowAttachments?: boolean;
  maxAttachmentSizeMb?: number;
  allowAnonymous?: boolean;
  requireReadReceipt?: boolean;
  allowPin?: boolean;
  prefixes?: string[];
  sortOrder?: number;
  permissions?: BoardPermissionRuleInput[];
}

export interface UpdateBoardDto {
  name?: string;
  slug?: string | null;
  description?: string | null;
  boardType?: BoardType;
  icon?: string;
  color?: string;
  allowComments?: boolean;
  allowReactions?: boolean;
  allowAttachments?: boolean;
  maxAttachmentSizeMb?: number;
  allowAnonymous?: boolean;
  requireReadReceipt?: boolean;
  allowPin?: boolean;
  prefixes?: string[];
  sortOrder?: number;
  isArchived?: boolean;
}

export interface ReorderBoardsDto {
  boardIds: string[];
}

export interface SetBoardPermissionsDto {
  permissions: BoardPermissionRuleInput[];
}

export interface BoardAttachmentDto {
  id: string;
  tenantId: string;
  boardId: string;
  postId?: string | null;
  uploaderId?: string | null;
  filename: string;
  contentType: string;
  sizeBytes: number;
  isInline: boolean;
  createdAt: string;
}

export interface BoardReactionSummaryDto {
  emoji: string;
  count: number;
  reactedByMe: boolean;
}

export interface BoardPostDto {
  id: string;
  tenantId: string;
  boardId: string;
  boardName?: string;
  authorId: string | null;
  authorName: string;
  authorDepartment?: string | null;
  isMine: boolean;
  isAnonymous: boolean;
  prefix?: string | null;
  title: string;
  isPinned: boolean;
  isMustRead: boolean;
  isDraft: boolean;
  isBlinded: boolean;
  viewCount: number;
  commentCount: number;
  reactionCount: number;
  attachmentCount?: number;
  isReadByMe?: boolean;
  isAcknowledgedByMe?: boolean;
  isBookmarkedByMe?: boolean;
  publishedAt?: string | null;
  createdAt: string;
  updatedAt: string;
}

export interface BoardPostDetailDto extends BoardPostDto {
  contentHtml: string;
  blindReason?: string | null;
  attachments: BoardAttachmentDto[];
  reactions: BoardReactionSummaryDto[];
}

export interface BoardPostListResponse {
  items: BoardPostDto[];
  total: number;
  page: number;
  pageSize: number;
}

export interface BoardFeedResponse {
  mustReadUnread: BoardPostDto[];
  recentPosts: BoardPostDto[];
  total: number;
  page: number;
  pageSize: number;
}

export interface CreateBoardPostDto {
  title: string;
  contentHtml: string;
  prefix?: string | null;
  isAnonymous?: boolean;
  isPinned?: boolean;
  isMustRead?: boolean;
  isDraft?: boolean;
  attachmentIds?: string[];
}

export interface UpdateBoardPostDto {
  title?: string;
  contentHtml?: string;
  prefix?: string | null;
  isAnonymous?: boolean;
  isPinned?: boolean;
  isMustRead?: boolean;
  isDraft?: boolean;
  attachmentIds?: string[];
}

export interface BoardCommentDto {
  id: string;
  tenantId: string;
  postId: string;
  parentId?: string | null;
  authorId: string | null;
  authorName: string;
  authorDepartment?: string | null;
  isMine: boolean;
  isAnonymous: boolean;
  content: string;
  isBlinded: boolean;
  isDeleted: boolean;
  createdAt: string;
  updatedAt: string;
}

export interface CreateBoardCommentDto {
  content: string;
  parentId?: string | null;
  isAnonymous?: boolean;
}

export interface UpdateBoardCommentDto {
  content: string;
}

export interface BoardReadReceiptUserDto {
  userId: string;
  userName: string;
  departmentName?: string | null;
  readAt: string;
  acknowledgedAt?: string | null;
}

export interface BoardReadStatusResponse {
  postId: string;
  totalReadCount: number;
  acknowledgedCount: number;
  readers: BoardReadReceiptUserDto[];
}

export interface BoardReportDto {
  id: string;
  tenantId: string;
  boardId: string;
  boardName?: string;
  postId: string;
  postTitle?: string;
  commentId?: string | null;
  reporterId: string;
  reporterName?: string;
  reason: string;
  detail?: string | null;
  status: BoardReportStatus;
  resolvedBy?: string | null;
  resolvedNote?: string | null;
  resolvedAt?: string | null;
  createdAt: string;
}

export interface CreateBoardReportDto {
  reason: string;
  detail?: string | null;
  commentId?: string | null;
}

export interface ResolveBoardReportDto {
  action: 'blind' | 'dismiss' | 'restore';
  note?: string | null;
}

export interface ServiceLinksDto {
  webmailUrl: string;
  deskUrl: string;
  driveUrl: string;
}

// ==========================================
// Facility & Resource Booking (FAC) Types
// ==========================================

export const FacilityStatus = {
  ACTIVE: 'ACTIVE',
  MAINTENANCE: 'MAINTENANCE',
  INACTIVE: 'INACTIVE',
} as const;
export type FacilityStatus = (typeof FacilityStatus)[keyof typeof FacilityStatus];

export const FacilityApprovalPolicy = {
  INSTANT: 'INSTANT',
  APPROVAL: 'APPROVAL',
} as const;
export type FacilityApprovalPolicy =
  (typeof FacilityApprovalPolicy)[keyof typeof FacilityApprovalPolicy];

export const FacilityBookingStatus = {
  PENDING: 'PENDING',
  APPROVED: 'APPROVED',
  REJECTED: 'REJECTED',
  CANCELLED: 'CANCELLED',
} as const;
export type FacilityBookingStatus =
  (typeof FacilityBookingStatus)[keyof typeof FacilityBookingStatus];

export const FacilityBookingAction = {
  CREATED: 'CREATED',
  APPROVED: 'APPROVED',
  REJECTED: 'REJECTED',
  CANCELLED: 'CANCELLED',
  UPDATED: 'UPDATED',
} as const;
export type FacilityBookingAction =
  (typeof FacilityBookingAction)[keyof typeof FacilityBookingAction];

export const FacilityBookingActorRole = {
  REQUESTER: 'REQUESTER',
  FACILITY_MANAGER: 'FACILITY_MANAGER',
  ADMIN: 'ADMIN',
  SYSTEM: 'SYSTEM',
} as const;
export type FacilityBookingActorRole =
  (typeof FacilityBookingActorRole)[keyof typeof FacilityBookingActorRole];

export interface FacilityGroupDto {
  id: string;
  tenantId: string;
  name: string;
  description: string | null;
  icon: string;
  color: string;
  sortOrder: number;
  isActive: boolean;
  allowVisitorManagement: boolean;
  facilityCount?: number | null;
  createdBy?: string | null;
  createdAt: string;
  updatedAt: string;
}

export interface CreateFacilityGroupRequest {
  name: string;
  description?: string | null;
  icon?: string;
  color?: string;
  sortOrder?: number;
  isActive?: boolean;
  allowVisitorManagement?: boolean;
}

export interface UpdateFacilityGroupRequest {
  name?: string;
  description?: string | null;
  icon?: string;
  color?: string;
  sortOrder?: number;
  isActive?: boolean;
  allowVisitorManagement?: boolean;
}

export interface ReorderFacilityGroupsRequest {
  groupIds: string[];
}

export interface FacilityManagerDto {
  id: string;
  facilityId: string;
  userId: string;
  userName: string;
  userEmail: string;
  departmentName?: string | null;
  receiveNotifications: boolean;
  createdAt: string;
}

export interface FacilityManagerInput {
  userId: string;
  receiveNotifications?: boolean;
}

export interface FacilityDto {
  id: string;
  tenantId: string;
  groupId: string | null;
  groupName?: string | null;
  name: string;
  code: string | null;
  location: string | null;
  capacity: number | null;
  description: string | null;
  amenities: string[];
  imageUrl: string | null;
  status: FacilityStatus;
  approvalPolicy: FacilityApprovalPolicy;
  maxAdvanceDays: number;
  maxDurationMinutes: number;
  allowRecurring: boolean;
  operatingStartTime: string | null;
  operatingEndTime: string | null;
  sortOrder: number;
  managerCount?: number | null;
  isManager?: boolean | null;
  createdBy?: string | null;
  createdAt: string;
  updatedAt: string;
}

export interface FacilityDetailDto extends FacilityDto {
  managers: FacilityManagerDto[];
}

export interface FacilityListResponse {
  items: FacilityDto[];
  total: number;
  page: number;
  pageSize: number;
}

export interface CreateFacilityRequest {
  groupId?: string | null;
  name: string;
  code?: string | null;
  location?: string | null;
  capacity?: number | null;
  description?: string | null;
  amenities?: string[];
  imageUrl?: string | null;
  status?: FacilityStatus;
  approvalPolicy?: FacilityApprovalPolicy;
  maxAdvanceDays?: number;
  maxDurationMinutes?: number;
  allowRecurring?: boolean;
  operatingStartTime?: string | null;
  operatingEndTime?: string | null;
  sortOrder?: number;
  managers?: FacilityManagerInput[];
}

export interface UpdateFacilityRequest {
  groupId?: string | null;
  name?: string;
  code?: string | null;
  location?: string | null;
  capacity?: number | null;
  description?: string | null;
  amenities?: string[];
  imageUrl?: string | null;
  status?: FacilityStatus;
  approvalPolicy?: FacilityApprovalPolicy;
  maxAdvanceDays?: number;
  maxDurationMinutes?: number;
  allowRecurring?: boolean;
  operatingStartTime?: string | null;
  operatingEndTime?: string | null;
  sortOrder?: number;
}

export interface SetFacilityManagersRequest {
  managers: FacilityManagerInput[];
}

export interface FacilityBookingDto {
  id: string;
  tenantId: string;
  facilityId: string;
  facilityName: string;
  facilityLocation?: string | null;
  groupId?: string | null;
  groupName?: string | null;
  requesterId: string;
  requesterName: string;
  requesterDepartment?: string | null;
  title: string;
  purpose: string | null;
  attendeeCount: number | null;
  startAt: string;
  endAt: string;
  timezone: string;
  status: FacilityBookingStatus;
  recurrenceGroupId: string | null;
  recurrenceRule: string | null;
  approvedBy: string | null;
  approvedByName?: string | null;
  approvedAt: string | null;
  rejectedBy: string | null;
  rejectedByName?: string | null;
  rejectedAt: string | null;
  rejectReason: string | null;
  cancelledBy: string | null;
  cancelledByName?: string | null;
  cancelledAt: string | null;
  cancelReason: string | null;
  isMine?: boolean | null;
  canManage?: boolean | null;
  createdAt: string;
  updatedAt: string;
}

export interface FacilityBookingHistoryDto {
  id: string;
  tenantId: string;
  bookingId: string;
  actorId: string | null;
  actorName?: string | null;
  actorRole: FacilityBookingActorRole;
  action: FacilityBookingAction;
  fromStatus: FacilityBookingStatus | null;
  toStatus: FacilityBookingStatus;
  reason: string | null;
  createdAt: string;
}

export interface FacilityBookingDetailDto extends FacilityBookingDto {
  histories: FacilityBookingHistoryDto[];
}

export interface FacilityBookingListResponse {
  items: FacilityBookingDto[];
  total: number;
  page: number;
  pageSize: number;
}

export interface ExternalAttendeeInput {
  name: string;
  email: string;
  phone?: string | null;
  company?: string | null;
}

export interface CreateFacilityBookingRequest {
  facilityId: string;
  title: string;
  purpose?: string | null;
  attendeeCount?: number | null;
  startAt: string;
  endAt: string;
  timezone?: string;
  recurrenceRule?: string | null;
  externalAttendees?: ExternalAttendeeInput[];
}

export interface CreateFacilityBookingResponse {
  booking: FacilityBookingDto;
  createdCount: number;
  recurrenceGroupId: string | null;
}

export interface ApproveFacilityBookingRequest {
  note?: string | null;
}

export interface RejectFacilityBookingRequest {
  rejectReason: string;
}

export interface CancelFacilityBookingRequest {
  cancelReason: string;
}

export interface FacilityTimelineSlotDto {
  bookingId: string;
  facilityId: string;
  title: string;
  requesterId: string;
  requesterName: string;
  startAt: string;
  endAt: string;
  status: FacilityBookingStatus;
  isMine: boolean;
}

export interface FacilityTimelineItemDto {
  facility: FacilityDto;
  slots: FacilityTimelineSlotDto[];
}

export interface FacilityTimelineResponse {
  startAt: string;
  endAt: string;
  facilities: FacilityTimelineItemDto[];
}

export interface AdminFacilityListQuery {
  groupId?: string;
  status?: FacilityStatus;
  approvalPolicy?: FacilityApprovalPolicy;
  search?: string;
  page?: number;
  pageSize?: number;
}

export interface DeskFacilityListQuery {
  groupId?: string;
  status?: FacilityStatus;
  search?: string;
  onlyManageable?: boolean;
}

export interface AdminFacilityBookingListQuery {
  facilityId?: string;
  groupId?: string;
  status?: FacilityBookingStatus;
  requesterId?: string;
  startFrom?: string;
  endTo?: string;
  search?: string;
  page?: number;
  pageSize?: number;
}

export interface MyFacilityBookingListQuery {
  status?: FacilityBookingStatus;
  upcomingOnly?: boolean;
  startFrom?: string;
  endTo?: string;
  page?: number;
  pageSize?: number;
}

export interface PendingApprovalListQuery {
  facilityId?: string;
  page?: number;
  pageSize?: number;
}

export interface FacilityTimelineQuery {
  startAt: string;
  endAt: string;
  facilityId?: string;
  groupId?: string;
}


// =============================================================================
// 방문관리 서비스 (VIS: Visitor Management)
// =============================================================================

export enum VisitorStatus {
  RECEPTION_PENDING = 'RECEPTION_PENDING',
  REQUESTED = 'REQUESTED',
  APPROVED = 'APPROVED',
  REJECTED = 'REJECTED',
  CANCELLED = 'CANCELLED',
  CHECKED_IN = 'CHECKED_IN',
  CHECKED_OUT = 'CHECKED_OUT',
  NO_SHOW = 'NO_SHOW',
}

export enum VisitorApprovalPolicy {
  HOST_ONLY = 'HOST_ONLY',
  HOST_AND_SECURITY = 'HOST_AND_SECURITY',
  SECURITY_ONLY = 'SECURITY_ONLY',
  AUTO = 'AUTO',
}

export enum VisitorZoneSecurityLevel {
  GENERAL = 'GENERAL',
  RESTRICTED = 'RESTRICTED',
  HIGH_SECURITY = 'HIGH_SECURITY',
}

export enum VisitorTermType {
  PRIVACY = 'PRIVACY',
  NDA = 'NDA',
}

export enum VisitorVisitType {
  INVITED = 'INVITED',
  WALK_IN = 'WALK_IN',
}

export enum VisitorStaffRoleType {
  SECURITY_APPROVER = 'SECURITY_APPROVER',
  RECEPTIONIST = 'RECEPTIONIST',
}

export enum VisitorActorRole {
  HOST = 'HOST',
  SECURITY = 'SECURITY',
  RECEPTION = 'RECEPTION',
  ADMIN = 'ADMIN',
  VISITOR = 'VISITOR',
  SYSTEM = 'SYSTEM',
}

export interface VisitorSiteDto {
  id: string;
  tenantId: string;
  name: string;
  code: string | null;
  address: string | null;
  description: string | null;
  isActive: boolean;
  sortOrder: number;
  createdAt: string;
  updatedAt: string;
}

export interface CreateVisitorSiteRequest {
  name: string;
  code?: string | null;
  address?: string | null;
  description?: string | null;
  isActive?: boolean;
  sortOrder?: number;
}

export type UpdateVisitorSiteRequest = Partial<CreateVisitorSiteRequest>;

export interface VisitorZoneDto {
  id: string;
  tenantId: string;
  siteId: string;
  siteName?: string;
  name: string;
  code: string | null;
  securityLevel: VisitorZoneSecurityLevel;
  description: string | null;
  isActive: boolean;
  sortOrder: number;
  createdAt: string;
  updatedAt: string;
}

export interface CreateVisitorZoneRequest {
  siteId: string;
  name: string;
  code?: string | null;
  securityLevel?: VisitorZoneSecurityLevel;
  description?: string | null;
  isActive?: boolean;
  sortOrder?: number;
}

export type UpdateVisitorZoneRequest = Partial<CreateVisitorZoneRequest>;

export interface VisitorPolicyDto {
  id: string;
  tenantId: string;
  zoneId: string | null;
  zoneName?: string | null;
  visitPurposeType: string;
  approvalPolicy: VisitorApprovalPolicy;
  requireDeviceDeclaration: boolean;
  allowVehicleRegistration: boolean;
  retentionDays: number;
  isActive: boolean;
  createdAt: string;
  updatedAt: string;
}

export interface UpsertVisitorPolicyRequest {
  zoneId?: string | null;
  visitPurposeType?: string;
  approvalPolicy: VisitorApprovalPolicy;
  requireDeviceDeclaration: boolean;
  allowVehicleRegistration: boolean;
  retentionDays: number;
  isActive?: boolean;
}

export interface VisitorTermDto {
  id: string;
  tenantId: string;
  termType: VisitorTermType;
  version: string;
  title: string;
  contentHtml: string;
  isRequired: boolean;
  isActive: boolean;
  publishedAt: string | null;
  createdAt: string;
  updatedAt: string;
}

export interface CreateVisitorTermRequest {
  termType: VisitorTermType;
  version: string;
  title: string;
  contentHtml: string;
  isRequired?: boolean;
  isActive?: boolean;
}

export interface VisitorBlacklistDto {
  id: string;
  tenantId: string;
  visitorName: string;
  visitorEmail: string | null;
  visitorPhone: string | null;
  reason: string;
  isActive: boolean;
  createdAt: string;
  updatedAt: string;
}

export interface CreateVisitorBlacklistRequest {
  visitorName: string;
  visitorEmail?: string | null;
  visitorPhone?: string | null;
  reason: string;
}

export interface VisitorStaffRoleDto {
  id: string;
  tenantId: string;
  userId: string;
  userName?: string;
  userEmail?: string;
  roleType: VisitorStaffRoleType;
  siteId: string | null;
  siteName?: string | null;
  createdAt: string;
}

export interface VisitorDeviceItem {
  name: string;
  serialNumber?: string | null;
  quantity?: number;
}

export interface VisitorCompanionItem {
  name: string;
  company?: string | null;
  position?: string | null;
  phone?: string | null;
}

export interface VisitorRequestDto {
  id: string;
  tenantId: string;
  siteId: string;
  siteName?: string;
  zoneId: string;
  zoneName?: string;
  hostUserId: string;
  hostName?: string;
  hostEmail?: string;
  requestedHostName?: string | null;
  reservationCode: string;
  visitType: VisitorVisitType;
  status: VisitorStatus;
  approvalPolicySnapshot: VisitorApprovalPolicy;
  hostApprovedAt: string | null;
  securityApprovedAt: string | null;
  visitorName: string;
  visitorCompany: string | null;
  visitorPosition?: string | null;
  visitorEmail: string;
  visitorPhone: string;
  purpose: string;
  visitTitle?: string | null;
  memo?: string | null;
  companionCount?: number;
  companions?: VisitorCompanionItem[];
  vehicleNumber: string | null;
  devices: VisitorDeviceItem[];
  plannedStartAt: string;
  plannedEndAt: string;
  passBadgeNumber: string | null;
  idVerified: boolean;
  devicesVerified: boolean;
  checkedInAt: string | null;
  checkedOutAt: string | null;
  terminatedReason: string | null;
  piiMaskedAt: string | null;
  createdAt: string;
  updatedAt: string;
}

export interface VisitorAuditLogDto {
  id: string;
  requestId: string;
  actorId: string | null;
  actorName?: string | null;
  actorRole: VisitorActorRole;
  action: string;
  fromStatus: VisitorStatus | null;
  toStatus: VisitorStatus | null;
  reason: string | null;
  createdAt: string;
}

export interface VisitorConsentDto {
  id: string;
  termId: string;
  termType: VisitorTermType;
  termVersion: string;
  agreed: boolean;
  signatureName: string | null;
  agreedAt: string;
}

export interface VisitorRequestDetailDto extends VisitorRequestDto {
  qrPassUrl?: string | null;
  consents: VisitorConsentDto[];
  auditLogs: VisitorAuditLogDto[];
}

export interface CreateVisitorRequest {
  siteId: string;
  zoneId: string;
  hostUserId?: string;
  visitorName: string;
  visitorCompany?: string | null;
  visitorEmail: string;
  visitorPhone: string;
  purpose: string;
  visitTitle?: string | null;
  memo?: string | null;
  vehicleNumber?: string | null;
  devices?: VisitorDeviceItem[];
  plannedStartAt: string;
  plannedEndAt: string;
  bookFacility?: boolean;
}

export type UpdateVisitorRequest = Partial<CreateVisitorRequest>;

export interface VisitorReasonActionRequest {
  reason: string;
}

export interface VisitorCheckInRequest {
  passBadgeNumber?: string | null;
  idVerified: boolean;
  devicesVerified: boolean;
}

export interface ReceptionDashboardSummaryDto {
  date: string;
  expectedCount: number;
  checkedInCount: number;
  checkedOutCount: number;
  noShowCount: number;
}

export interface PublicVisitorPassDto {
  reservationCode: string;
  status: VisitorStatus;
  siteName: string;
  zoneName: string;
  hostName: string;
  visitorName: string;
  visitorCompany: string | null;
  visitorEmailMasked: string;
  visitorPhoneMasked: string;
  purpose: string;
  visitTitle?: string | null;
  vehicleNumber: string | null;
  devices: VisitorDeviceItem[];
  plannedStartAt: string;
  plannedEndAt: string;
  requireDeviceDeclaration: boolean;
  allowVehicleRegistration: boolean;
  activeTerms: VisitorTermDto[];
  consents: VisitorConsentDto[];
  qrPayload: string | null;
}

export interface PublicVisitorPreRegisterRequest {
  visitorName?: string;
  visitorCompany?: string | null;
  visitorPhone?: string;
  vehicleNumber?: string | null;
  devices?: VisitorDeviceItem[];
  noDevices?: boolean;
  consents: {
    termId: string;
    agreed: boolean;
    signatureName?: string | null;
  }[];
}

export interface PublicWalkInSiteInfoDto {
  siteId: string;
  siteName: string;
  activeTerms: VisitorTermDto[];
  allowVehicleRegistration: boolean;
  requireDeviceDeclaration: boolean;
}

export interface PublicWalkInRegisterRequest {
  visitorName: string;
  visitorCompany?: string | null;
  visitorPosition?: string | null;
  visitorEmail: string;
  visitorPhone: string;
  requestedHostName: string;
  purpose: string;
  companionCount?: number;
  companions?: VisitorCompanionItem[];
  vehicleNumber?: string | null;
  devices?: VisitorDeviceItem[];
  noDevices?: boolean;
  consents: {
    termId: string;
    agreed: boolean;
    signatureName?: string | null;
  }[];
}

export interface ReceptionDispatchWalkInRequest {
  hostUserId: string;
  visitorName?: string;
  visitorCompany?: string | null;
  visitorPosition?: string | null;
  visitorEmail?: string;
  visitorPhone?: string;
  purpose?: string;
  companionCount?: number;
  companions?: VisitorCompanionItem[];
  siteId?: string;
  zoneId?: string | null;
}

export interface VisitorApproveRequest {
  siteId?: string;
  zoneId?: string;
}

// ==========================================
// Enterprise Drive (DRIVE) Types
// ==========================================

export const DriveItemType = {
  FOLDER: 'FOLDER',
  FILE: 'FILE',
} as const;
export type DriveItemType = (typeof DriveItemType)[keyof typeof DriveItemType];

export const DriveScope = {
  MY: 'MY',
  TEAM: 'TEAM',
} as const;
export type DriveScope = (typeof DriveScope)[keyof typeof DriveScope];

export const DriveShareTargetType = {
  USER: 'USER',
  DEPARTMENT: 'DEPARTMENT',
} as const;
export type DriveShareTargetType =
  (typeof DriveShareTargetType)[keyof typeof DriveShareTargetType];

export const DriveSharePermission = {
  VIEW: 'VIEW',
  EDIT: 'EDIT',
  MANAGE: 'MANAGE',
} as const;
export type DriveSharePermission =
  (typeof DriveSharePermission)[keyof typeof DriveSharePermission];

export const DriveUploadSessionStatus = {
  INIT: 'INIT',
  UPLOADING: 'UPLOADING',
  COMPLETED: 'COMPLETED',
  ABORTED: 'ABORTED',
  EXPIRED: 'EXPIRED',
} as const;
export type DriveUploadSessionStatus =
  (typeof DriveUploadSessionStatus)[keyof typeof DriveUploadSessionStatus];

export interface DriveItem {
  id: string;
  tenantId: string;
  ownerId: string;
  parentId?: string | null;
  scope: DriveScope | string;
  itemType: DriveItemType;
  name: string;
  storageKey?: string | null;
  sizeBytes: number;
  mimeType?: string | null;
  checksumSha256?: string | null;
  isStarred: boolean;
  trashedAt?: string | null;
  createdBy: string;
  createdAt: string;
  updatedAt: string;
}

export interface DriveShare {
  id: string;
  tenantId: string;
  itemId: string;
  targetType: DriveShareTargetType;
  targetId: string;
  targetName?: string;
  permission: DriveSharePermission;
  sharedBy: string;
  createdAt: string;
  updatedAt: string;
}

export interface DrivePublicLink {
  id: string;
  tenantId: string;
  itemId: string;
  token: string;
  shareUrl?: string;
  fileName?: string;
  sizeBytes?: number;
  hasPassword: boolean;
  expiresAt?: string | null;
  maxDownloads?: number | null;
  downloadCount: number;
  allowDownload: boolean;
  isActive: boolean;
  createdBy: string;
  createdAt: string;
  updatedAt: string;
}

export interface DriveLinkAttachmentItem {
  itemId: string;
  name: string;
  sizeBytes: number;
  mimeType?: string | null;
  expiresInDays: 7 | 30 | null;
  maxDownloads?: number | null;
  password?: string;
}

export interface DriveUploadSession {
  sessionId: string;
  fileName: string;
  totalSize: number;
  chunkSize: number;
  totalChunks: number;
  status: DriveUploadSessionStatus;
  expiresAt: string;
}

export interface DriveInitUploadRequest {
  fileName: string;
  totalSize: number;
  chunkSize?: number;
  parentId?: string | null;
  scope?: DriveScope;
  mimeType?: string | null;
}

export interface DriveUploadPartResponse {
  sessionId: string;
  partNumber: number;
  etag: string;
  uploadedPartsCount: number;
}

export interface DriveSingleUploadRequest {
  fileName: string;
  parentId?: string | null;
  scope?: DriveScope;
  mimeType?: string | null;
  contentBase64: string;
}

export interface UserDriveQuotaSummary {
  userId: string;
  driveQuotaBytes: number | null;
  driveUsedBytes: number;
  tenantStorageLimitBytes: number | null;
  tenantStorageUsedBytes: number;
}

// ============================================================
// Company Basic Info & Leave / Compensatory Leave Management
// ============================================================

export type LeaveBasisType = 'FISCAL_YEAR' | 'HIRE_DATE';
export type LeavePayType = 'PAID' | 'UNPAID';
export type LeaveDeductPool = 'ANNUAL' | 'COMPENSATORY' | 'NONE';
export type LeaveUnitType = 'FULL_DAY' | 'HALF_DAY' | 'HOURLY';
export type LeaveUsageStatus = 'RESERVED' | 'CONFIRMED' | 'CANCELLED';
export type LeaveSourceType = 'ADMIN_MANUAL' | 'APPROVAL' | 'EXTERNAL';
export type CompWorkType = 'OVERTIME' | 'HOLIDAY_WORK' | 'NIGHT_WORK' | 'OTHER';
export type CompCancelExpiredPolicy = 'RESTORE_EXPIRED' | 'EXTEND_GRACE_DAYS';

export interface CompanySettingsDto {
  tenantId: string;
  companyName: string;
  companyNameEn?: string | null;
  businessNumber?: string | null;
  representativeName?: string | null;
  contactPhone?: string | null;
  contactEmail?: string | null;
  postalCode?: string | null;
  address?: string | null;
  detailAddress?: string | null;
  fiscalStartMmdd: string; // "MM-DD"
  defaultLeaveBasis: LeaveBasisType;
  workDays: number[]; // [1,2,3,4,5] (1=Mon..7=Sun)
  dailyWorkMinutes: number; // default 480
  timezone: string;
  updatedBy?: string | null;
  updatedAt: string;
}

export interface UpdateCompanySettingsDto {
  companyName: string;
  companyNameEn?: string | null;
  businessNumber?: string | null;
  representativeName?: string | null;
  contactPhone?: string | null;
  contactEmail?: string | null;
  postalCode?: string | null;
  address?: string | null;
  detailAddress?: string | null;
  fiscalStartMmdd: string;
  defaultLeaveBasis: LeaveBasisType;
  workDays: number[];
  dailyWorkMinutes: number;
  timezone: string;
  note?: string;
}

export interface CompanySettingsAuditLogDto {
  id: string;
  tenantId: string;
  actorUserId: string;
  actorUserName?: string | null;
  changedFields: Record<string, { old: unknown; new: unknown }>;
  note?: string | null;
  createdAt: string;
}

export interface LeavePolicyDto {
  tenantId: string;
  carryOverEnabled: boolean;
  carryOverMaxMinutes: number;
  prorateUnderOneYear: boolean;
  compDefaultExpiryMonths: number | null;
  compCancelExpiredPolicy: CompCancelExpiredPolicy;
  compCancelGraceDays: number;
  updatedBy?: string | null;
  updatedAt: string;
}

export interface UpdateLeavePolicyDto {
  carryOverEnabled: boolean;
  carryOverMaxMinutes: number;
  prorateUnderOneYear: boolean;
  compDefaultExpiryMonths: number | null;
  compCancelExpiredPolicy: CompCancelExpiredPolicy;
  compCancelGraceDays: number;
}

export interface LeaveTypeDto {
  id: string;
  code: string;
  name: string;
  payType: LeavePayType;
  deductPool: LeaveDeductPool;
  unitType: LeaveUnitType;
  defaultMinutes: number;
  excludeHolidays: boolean;
  isSystem: boolean;
  isActive: boolean;
  sortOrder: number;
  description?: string | null;
  createdAt: string;
  updatedAt: string;
}

export interface CreateLeaveTypeDto {
  code: string;
  name: string;
  payType: LeavePayType;
  deductPool: LeaveDeductPool;
  unitType: LeaveUnitType;
  defaultMinutes: number;
  excludeHolidays?: boolean;
  isActive?: boolean;
  sortOrder?: number;
  description?: string | null;
}

export interface UpdateLeaveTypeDto {
  name?: string;
  payType?: LeavePayType;
  deductPool?: LeaveDeductPool;
  unitType?: LeaveUnitType;
  defaultMinutes?: number;
  excludeHolidays?: boolean;
  isActive?: boolean;
  sortOrder?: number;
  description?: string | null;
}

export interface AnnualBalanceSummary {
  grantedMinutes: number;
  adjustedMinutes: number;
  usedMinutes: number;
  reservedMinutes: number;
  remainingMinutes: number;
}

export interface CompBalanceSummary {
  grantedMinutes: number;
  usedMinutes: number;
  reservedMinutes: number;
  expiringSoonMinutes: number;
  remainingMinutes: number;
}

export interface UserLeaveBalanceDto {
  userId: string;
  userName: string;
  email?: string | null;
  departmentId?: string | null;
  departmentName?: string | null;
  hireDate?: string | null;
  leaveYear: number;
  dailyWorkMinutes: number;
  annual: AnnualBalanceSummary;
  compensatory: CompBalanceSummary;
  paidUsedMinutes: number;
  unpaidUsedMinutes: number;
}

export interface PaginatedLeaveBalancesResponse {
  items: UserLeaveBalanceDto[];
  total: number;
  page: number;
  limit: number;
  totalPages: number;
}

export interface LeaveCompGrantDto {
  id: string;
  userId: string;
  userName?: string | null;
  workType: CompWorkType;
  workDate: string;
  workedMinutes: number;
  multiplier: number;
  grantedMinutes: number;
  remainingMinutes: number;
  reservedMinutes: number;
  expiresAt: string | null;
  reason: string;
  createdBy: string;
  createdAt: string;
}

export interface CreateLeaveCompGrantDto {
  userId: string;
  workType: CompWorkType;
  workDate: string;
  workedMinutes: number;
  multiplier: number;
  grantedMinutes: number;
  expiresAt?: string | null;
  reason: string;
}

export interface CreateLeaveAdjustmentDto {
  userId: string;
  leaveYear: number;
  deltaMinutes: number;
  reason: string;
}

export interface LeaveUsagePreviewRequestDto {
  userId: string;
  leaveTypeId: string;
  startDate: string; // YYYY-MM-DD
  endDate: string; // YYYY-MM-DD
  overrideMinutes?: number | null;
}

export interface LeaveUsagePreviewResponseDto {
  leaveTypeId: string;
  payType: LeavePayType;
  deductPool: LeaveDeductPool;
  calculatedMinutes: number;
  workDaysCount: number;
  excludedHolidayDates: string[];
  hasOverlap: boolean;
  overlappingUsageIds: string[];
  sufficientBalance: boolean;
  availableMinutes: number;
  shortfallMinutes: number;
}

export interface CreateLeaveUsageDto {
  userId: string;
  leaveTypeId: string;
  startDate: string;
  endDate: string;
  overrideMinutes?: number | null;
  status?: 'RESERVED' | 'CONFIRMED';
  sourceType?: LeaveSourceType;
  externalRefId?: string | null;
  reason?: string | null;
}

export interface LeaveUsageDto {
  id: string;
  userId: string;
  userName?: string | null;
  departmentName?: string | null;
  leaveTypeId: string;
  leaveTypeName?: string | null;
  leaveYear: number;
  payType: LeavePayType;
  deductPool: LeaveDeductPool;
  startDate: string;
  endDate: string;
  minutes: number;
  status: LeaveUsageStatus;
  sourceType: LeaveSourceType;
  externalRefId?: string | null;
  reason?: string | null;
  createdBy: string;
  confirmedAt?: string | null;
  cancelledBy?: string | null;
  cancelledAt?: string | null;
  cancelReason?: string | null;
  createdAt: string;
}

export type BatchLeaveAdjustMode =
  | 'ANNUAL_ADJUST'
  | 'ANNUAL_USE'
  | 'COMP_GRANT'
  | 'COMP_USE';

export interface BatchLeaveAdjustDto {
  mode: BatchLeaveAdjustMode;
  userIds?: string[];
  departmentId?: string | null;
  leaveYear?: number;
  deltaMinutes?: number;
  workType?: CompWorkType;
  workDate?: string;
  workedMinutes?: number;
  multiplier?: number;
  grantedMinutes?: number;
  expiresAt?: string | null;
  noExpiry?: boolean;
  leaveTypeId?: string;
  startDate?: string;
  endDate?: string;
  overrideMinutes?: number | null;
  reason?: string | null;
}

export interface BatchLeaveAdjustErrorItem {
  userId: string;
  userName: string;
  reason: string;
}

export interface BatchLeaveAdjustResultDto {
  totalTargets: number;
  succeededCount: number;
  skippedCount: number;
  errors: BatchLeaveAdjustErrorItem[];
}

export interface LeaveAnnualGrantLogDto {
  id: string;
  userId: string;
  leaveYear: number;
  source: 'MANUAL_GENERATE' | 'BATCH_FISCAL' | 'BATCH_MONTHLY' | string;
  action: 'CREATED' | 'OVERWRITTEN' | 'MONTHLY_ACCRUED' | string;
  periodStart: string;
  periodEnd: string;
  baseMinutes: number;
  monthlyMinutes: number;
  carryOverMinutes: number;
  grantedMinutes: number;
  actorUserId?: string | null;
  actorName?: string | null;
  createdAt: string;
}

export interface LeaveAdjustmentDto {
  id: string;
  userId: string;
  userName?: string | null;
  leaveYear: number;
  deltaMinutes: number;
  reason: string;
  actorUserId: string;
  createdAt: string;
}

export interface UserLeaveGrantHistoryDto {
  annualGrantLogs: LeaveAnnualGrantLogDto[];
  adjustments: LeaveAdjustmentDto[];
  compGrants: LeaveCompGrantDto[];
}

export type LeaveBatchCode = 'LEAVE_ANNUAL_GRANT' | 'LEAVE_MONTHLY_UNDER_1Y';
export type BatchTriggerType = 'AUTO' | 'MANUAL';
export type BatchRunStatus = 'SUCCESS' | 'FAILED' | 'SKIPPED';

export interface TenantBatchConfigDto {
  tenantId: string;
  batchCode: LeaveBatchCode;
  name: string;
  description: string;
  enabled: boolean;
  runHour: number;
  runMinute: number;
  timezone: string;
  fiscalStartMmdd: string;
  lastRunDate?: string | null;
  lastRunAt?: string | null;
  updatedAt?: string | null;
}

export interface UpdateTenantBatchConfigDto {
  enabled: boolean;
  runHour: number;
  runMinute: number;
}

export interface TenantBatchLogDto {
  id: string;
  tenantId: string;
  batchCode: LeaveBatchCode;
  triggerType: BatchTriggerType;
  status: BatchRunStatus;
  targetYear?: number | null;
  targetCount: number;
  grantedCount: number;
  skippedCount: number;
  summaryJson?: Record<string, unknown> | null;
  errorMessage?: string | null;
  triggeredBy?: string | null;
  triggeredByName?: string | null;
  startedAt: string;
  finishedAt?: string | null;
}

export interface RunLeaveBatchRequestDto {
  batchCode: LeaveBatchCode;
  leaveYear?: number;
  overwrite?: boolean;
}

export interface RunLeaveBatchResponseDto {
  log: TenantBatchLogDto;
  message: string;
}

// ==========================================
// Form Builder & Tenant Form Management Types
// ==========================================

export type FormStatus = 'DRAFT' | 'PUBLISHED' | 'ARCHIVED';

export type ElementsType =
  | 'TextField'
  | 'NumberField'
  | 'TextAreaField'
  | 'DateField'
  | 'SelectField'
  | 'CheckboxField'
  | 'SeparatorField'
  | 'SpacerField'
  | 'DocumentTitleField'
  | 'RichTextField'
  | 'GroupField';

export type FormAutoBindSource =
  | 'NONE'
  | 'TENANT_NAME'
  | 'USER_NAME'
  | 'DEPT_NAME'
  | 'TODAY';

export type FormFieldLayout = 'vertical' | 'horizontal';

export type FormLabelAlign = 'left' | 'center' | 'right';

export interface FormFieldKeyOption {
  key: string;
  label: string;
  description?: string;
}

export interface FormFieldKeyGroup {
  groupId: 'company' | 'user' | 'document' | string;
  groupLabel: string;
  items: FormFieldKeyOption[];
}

export interface CommonFieldAttributes {
  fieldKey?: string;
  defaultValue?: string;
  autoBindSource?: FormAutoBindSource;
  readOnly?: boolean;
  layout?: FormFieldLayout;
  labelCols?: number;
  labelAlign?: FormLabelAlign;
  /** @deprecated 하위 호환용 px 너비 (신규는 labelCols 사용) */
  labelWidth?: number;
  colSpan?: number;
  pageIndex?: number;
}

export interface FormElementInstance {
  id: string;
  type: ElementsType;
  extraAttributes?: Record<string, unknown> & CommonFieldAttributes;
  children?: FormElementInstance[];
}

export type FormPaperOrientation = 'PORTRAIT' | 'LANDSCAPE';

export interface FormLayoutConfig {
  paperSize?: 'A4';
  orientation?: FormPaperOrientation;
  pageCount?: number;
  paperMaxWidth?: number;
  paddingX?: number;
  paddingY?: number;
  showBorder?: boolean;
}

export interface FormCategoryDto {
  id: string;
  tenantId: string;
  parentId?: string | null;
  name: string;
  sortOrder: number;
  isActive: boolean;
  createdAt: string;
  updatedAt: string;
}

export interface CreateFormCategoryDto {
  parentId?: string | null;
  name: string;
  sortOrder?: number;
  isActive?: boolean;
}

export interface UpdateFormCategoryDto {
  parentId?: string | null;
  name?: string;
  sortOrder?: number;
  isActive?: boolean;
}

export interface FormDto {
  id: string;
  tenantId: string;
  categoryId?: string | null;
  categoryName?: string | null;
  code: string;
  name: string;
  description?: string | null;
  status: FormStatus;
  currentVersion: number;
  layoutConfigJson: FormLayoutConfig;
  elementsJson: FormElementInstance[];
  sortOrder: number;
  isActive: boolean;
  createdBy: string;
  updatedBy?: string | null;
  createdAt: string;
  updatedAt: string;
}

export interface CreateFormDto {
  categoryId?: string | null;
  code: string;
  name: string;
  description?: string | null;
  layoutConfigJson?: FormLayoutConfig;
  elementsJson?: FormElementInstance[];
  sortOrder?: number;
  isActive?: boolean;
}

export interface UpdateFormDto {
  categoryId?: string | null;
  code?: string;
  name?: string;
  description?: string | null;
  status?: FormStatus;
  layoutConfigJson?: FormLayoutConfig;
  elementsJson?: FormElementInstance[];
  sortOrder?: number;
  isActive?: boolean;
}

export interface FormRevisionDto {
  id: string;
  tenantId: string;
  formId: string;
  version: number;
  layoutConfigJson: FormLayoutConfig;
  elementsJson: FormElementInstance[];
  publishedBy: string;
  publishedAt: string;
}

export interface FormListResponseDto {
  items: FormDto[];
  total: number;
  page: number;
  pageSize: number;
}




