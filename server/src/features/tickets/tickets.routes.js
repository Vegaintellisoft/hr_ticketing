import express from 'express';
import { authenticate, requirePermission, requireAnyPermission } from '../../middleware/authenticate.js';
import { PERMISSIONS } from '../../shared/constants.js';
import {
  ticketListQuerySchema,
  ticketUpdateSchema,
  assignSchema,
  replySchema,
  manualTicketCreateSchema,
} from '../../shared/schemas.js';
import {
  listTickets,
  getTicket,
  assignTicket,
  changeTicketStatus,
  postReply,
  findTicketEvents,
  createManualTicket,
} from './tickets.service.js';

const router = express.Router();

// All ticket routes require authentication
router.use(authenticate);

// GET /tickets
router.get('/', requirePermission(PERMISSIONS.TICKET_READ_OWN), async (req, res, next) => {
  try {
    const filters = ticketListQuerySchema.parse(req.query);
    const result = await listTickets(req.user, filters);
    res.json(result);
  } catch (err) {
    next(err);
  }
});

// POST /tickets (Manual ticket creation on behalf of employee)
router.post(
  '/',
  requireAnyPermission(PERMISSIONS.TICKET_CREATE, PERMISSIONS.TICKET_REPLY, PERMISSIONS.USER_MANAGE),
  async (req, res, next) => {
    try {
      const body = manualTicketCreateSchema.parse(req.body);
      const ticket = await createManualTicket(req.user, body);
      res.status(201).json({ data: ticket });
    } catch (err) {
      next(err);
    }
  }
);

// GET /tickets/:id
router.get('/:id', requirePermission(PERMISSIONS.TICKET_READ_OWN), async (req, res, next) => {
  try {
    const ticket = await getTicket(req.user, req.params.id);
    res.json(ticket);
  } catch (err) {
    next(err);
  }
});

// GET /tickets/:id/events (audit trail)
router.get('/:id/events', requirePermission(PERMISSIONS.TICKET_EVENTS_READ), async (req, res, next) => {
  try {
    // Scope check via getTicket (throws 404 if not accessible)
    await getTicket(req.user, req.params.id);
    const events = await findTicketEvents(req.params.id);
    res.json({ data: events });
  } catch (err) {
    next(err);
  }
});

// POST /tickets/:id/assign
router.post('/:id/assign', async (req, res, next) => {
  try {
    const body = assignSchema.parse(req.body);
    const ticket = await assignTicket(req.user, req.params.id, body.assigneeId);
    res.json(ticket);
  } catch (err) {
    next(err);
  }
});

// PATCH /tickets/:id  (status / priority)
router.patch('/:id', async (req, res, next) => {
  try {
    const body = ticketUpdateSchema.parse(req.body);
    const ticket = await changeTicketStatus(req.user, req.params.id, body);
    res.json(ticket);
  } catch (err) {
    next(err);
  }
});

// POST /tickets/:id/messages  (reply or internal note)
router.post('/:id/messages', async (req, res, next) => {
  try {
    const body = replySchema.parse(req.body);
    const message = await postReply(req.user, req.params.id, body);
    res.status(201).json(message);
  } catch (err) {
    next(err);
  }
});

export default router;
