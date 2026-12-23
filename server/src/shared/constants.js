// Ticket statuses and priorities
export const STATUSES = /** @type {const} */ (['open', 'pending', 'resolved', 'closed']);
export const PRIORITIES = /** @type {const} */ (['low', 'normal', 'high', 'urgent']);

// RBAC
export const ROLES = /** @type {const} */ (['admin', 'hr', 'finance', 'business_management']);

export const PERMISSIONS = /** @type {const} */ ({
  TICKET_READ_ALL:    'ticket.read.all',
  TICKET_READ_OWN:    'ticket.read.own',
  TICKET_CREATE:      'ticket.create',
  TICKET_STATUS:      'ticket.status.change',
  TICKET_PRIORITY:    'ticket.priority.change',
  TICKET_RESOLVE:     'ticket.resolve',
  TICKET_EVENTS_READ: 'ticket.events.read',
  ASSIGN_SELF:        'assign.self',
  ASSIGN_OTHER:       'assign.other',
  TICKET_REPLY:       'ticket.reply',
  NOTE_INTERNAL:      'note.internal',
  USER_MANAGE:        'user.manage',
  OUTBOX_VIEW:        'outbox.view',
});

// Message directions
export const DIRECTIONS = /** @type {const} */ (['inbound', 'outbound', 'internal']);
