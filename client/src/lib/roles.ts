export const ROLES = ['admin', 'hr', 'finance', 'business_management'] as const

export const ROLE_LABELS: Record<string, string> = {
  admin: 'Admin',
  hr: 'HR',
  finance: 'Finance',
  business_management: 'Business Management',
  unassigned: 'Unassigned',
}

export function formatRoleLabel(role: string): string {
  return ROLE_LABELS[role] ?? (role ? role.charAt(0).toUpperCase() + role.slice(1) : '')
}
