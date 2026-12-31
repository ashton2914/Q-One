export type RegistrationPolicy = "admin_only" | "approval_required" | "auto_approve";

export interface ServerInfo {
  serverVersion: string;
  protocolVersion: number;
  fingerprint: string;
  hasAdmin?: boolean;
  serverLocked: boolean;
  encryptedMode: boolean;
  registrationPolicy: RegistrationPolicy;
  listenHost: string;
  listenPort: number;
}

export interface AuthenticatedUser {
  userId: string;
  username: string;
  displayName: string;
  isServerAdmin: boolean;
  mustChangePassword: boolean;
}

export interface AdminUserSummary {
  userId: string;
  username: string;
  displayName: string;
  email?: string | null;
  isServerAdmin: boolean;
  isActive: boolean;
  isApproved: boolean;
  mustChangePassword: boolean;
  createdAt: string;
}

export interface ProjectListEntry {
  id: string;
  name: string;
  createdAt: string;
  updatedAt: string;
  memberCount: number;
  blobBytes: number;
  encryptedMode: boolean;
  isProjectAdmin: boolean;
  canManageParts: boolean;
}

export interface ProjectMemberEntry {
  userId: string;
  username: string;
  displayName: string;
  isProjectAdmin: boolean;
  canManageParts: boolean;
}

export interface ServerStatus {
  running: boolean;
  uptimeSeconds: number;
  serverVersion: string;
  protocolVersion: number;
  fingerprint: string;
  listenHost: string;
  listenPort: number;
  encryptedMode: boolean;
  cpuUsagePercent: number;
  memoryUsedBytes: number;
  memoryTotalBytes: number;
  diskUsedBytes: number;
  diskTotalBytes: number;
  dataDirBytes: number;
}

export interface ActiveSessionInfo {
  sessionId: string;
  isCurrent: boolean;
  clientType: string;
  os: string;
  browser: string;
  userAgent?: string | null;
  remoteAddr?: string | null;
  authenticated: boolean;
  username?: string | null;
  displayName?: string | null;
  isServerAdmin: boolean;
  createdAt: string;
  lastActiveAt: string;
  loggedInAt?: string | null;
}

export interface BackupEntry {
  id: string;
  filename: string;
  sizeBytes: number;
  createdAt: string;
  trigger: string;
  includeProjects?: boolean;
}

export interface BackupConfig {
  enabled: boolean;
  intervalHours: number;
  retainCount: number;
  includeProjects?: boolean;
}

export type ModuleAccessLevel = "none" | "access" | "maintainer" | "admin";

export interface PartCapabilities {
  canManageParts: boolean;
  canManageDrawings: boolean;
  canManageAnnotsets: boolean;
  canManageMetrology: boolean;
  canManageMeasurements: boolean;
  canManageSimulation?: boolean;
  canEditContents: boolean;
  canView: boolean;
  drawingRole?: ModuleAccessLevel;
  annotsetRole?: ModuleAccessLevel;
  metrologyRole?: ModuleAccessLevel;
  measurementRole?: ModuleAccessLevel;
  simulationRole?: ModuleAccessLevel;
}

export type EffectivePartCaps = PartCapabilities;

export interface TeamMemberEntry {
  userId: string;
  username: string;
  displayName: string;
}

export interface TeamSummary {
  id: string;
  name: string;
  fullPath?: string;
  description: string;
  parentId: string | null;
  createdAt: string;
  members: TeamMemberEntry[];
}

export type PartGroupKey =
  | "part"
  | "drawing"
  | "annotset"
  | "simulation"
  | "metrology"
  | "measurement";

export type PartRoleLevel = "access" | "admin";
export type ModuleRoleLevel = "maintainer" | "admin";
export type RoleLevel = PartRoleLevel | ModuleRoleLevel;

export type ProjectGroupKey = "project_admin";

export interface PartGroupMemberEntry {
  id: string;
  principalType: "team" | "user";
  principalId: string;
  principalName: string;
  principalSubtitle?: string | null;
  roleLevel: RoleLevel;
  includeDownstream: boolean;
  inherited: boolean;
  isDirectOverride?: boolean;
  inheritedRoleLevel?: RoleLevel | null;
  inheritedDownstream?: boolean;
  inheritedFromPartId?: string | null;
  inheritedFromPartName?: string | null;
  inheritedFromGroup?: PartGroupKey | null;
}

export interface PartGroupState {
  groupKey: PartGroupKey;
  members: PartGroupMemberEntry[];
}

export interface ProjectGroupState {
  groupKey: ProjectGroupKey;
  members: PartGroupMemberEntry[];
}

export interface PartTreePart {
  id: string;
  parentId: string | null;
  name: string;
  partNumber: string;
  revision: string;
  notes: string;
  drawingIds: string[];
  latestDrawingId?: string | null;
}

export interface CollabCandidateEntry {
  userId: string;
  username: string;
  displayName: string;
  moduleRole: string;
}

export interface CollabCandidateSearchResult {
  candidates: CollabCandidateEntry[];
  totalMatched: number;
}

export interface CollabMemberEntry {
  userId: string;
  username: string;
  displayName: string;
  role: string;
}

export interface MyCollabItem {
  projectId: string;
  projectName: string;
  resourceKind: "annotset" | "mtd" | "measurement" | "simulation";
  resourceId: string;
  resourceName: string;
  partId: string | null;
  partName: string | null;
  myRole: "owner" | "contributor";
  canManage: boolean;
  owners: CollabMemberEntry[];
  collaborators: CollabMemberEntry[];
  candidates: CollabCandidateEntry[];
}

export interface MyCollaborationsResponse {
  sharedByMe: MyCollabItem[];
  sharedWithMe: MyCollabItem[];
}

export function formatBytes(bytes: number): string {
  if (bytes <= 0) return "0 B";
  const units = ["B", "KiB", "MiB", "GiB", "TiB"];
  const idx = Math.min(Math.floor(Math.log(bytes) / Math.log(1024)), units.length - 1);
  const val = bytes / Math.pow(1024, idx);
  return `${val.toFixed(idx === 0 ? 0 : 1)} ${units[idx]}`;
}
