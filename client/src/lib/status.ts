export const STATUS_LABELS: Record<string, string> = {
  open:     'Open',
  pending:  'In Progress',
  resolved: 'Resolved',
  closed:   'Closed',
}

export function formatStatusLabel(status: string): string {
  return STATUS_LABELS[status] ?? (status ? status.charAt(0).toUpperCase() + status.slice(1) : '')
}
