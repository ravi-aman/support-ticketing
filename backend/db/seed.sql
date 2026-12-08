-- Seed data for the Customer Support Ticketing system.
-- Every timestamp is relative to NOW(), so SLA states (breached / nearing / on track),
-- the 72-hour reopen window and the weekly charts look right whenever the seed runs.
-- All accounts use the password: Password123!

BEGIN;

-- ---------------------------------------------------------------------------
-- Users
-- ---------------------------------------------------------------------------
INSERT INTO users (id, name, email, password_hash, role, created_at) VALUES
  (1, 'Maya Patel',   'maya@supportqueue.local',  '$2a$10$mIFT4i6zleVTteHrDgBmE.Jw7VTLSAgXDOEDWfzyKDnq5S5meJu/u', 'supervisor', NOW() - INTERVAL '120 days'),
  (2, 'Liam Chen',    'liam@supportqueue.local',  '$2a$10$mIFT4i6zleVTteHrDgBmE.Jw7VTLSAgXDOEDWfzyKDnq5S5meJu/u', 'agent',      NOW() - INTERVAL '110 days'),
  (3, 'Sofia Rivera', 'sofia@supportqueue.local', '$2a$10$mIFT4i6zleVTteHrDgBmE.Jw7VTLSAgXDOEDWfzyKDnq5S5meJu/u', 'agent',      NOW() - INTERVAL '100 days'),
  (4, 'Noah Kim',     'noah@supportqueue.local',  '$2a$10$mIFT4i6zleVTteHrDgBmE.Jw7VTLSAgXDOEDWfzyKDnq5S5meJu/u', 'agent',      NOW() - INTERVAL '90 days');

-- ---------------------------------------------------------------------------
-- Tickets
-- ---------------------------------------------------------------------------
INSERT INTO tickets (
  id, subject, description, requester_name, requester_email, priority, category, status,
  primary_assignee_id, archived_at, closed_at, pending_started_at, total_pending_ms,
  first_responded_at, reopen_breach_cycle, created_at, updated_at
) VALUES
  -- 1. Urgent, never answered after 3 hours: BREACHED (target 1h)
  (1, 'Checkout page throws 500 error on payment submit',
   'Every time a customer clicks "Pay now" on our store the page shows "Internal Server Error". This started about an hour ago and we are losing orders.',
   'Daniel Okafor', 'daniel.okafor@brightmart.example', 'urgent', 'bug', 'open',
   2, NULL, NULL, NULL, 0,
   NULL, 0, NOW() - INTERVAL '3 hours', NOW() - INTERVAL '2 hours 45 minutes'),

  -- 2. High, unanswered for 3h20m: NEARING (75% of 4h = 3h)
  (2, 'Charged twice for annual subscription',
   'My card statement shows two charges of $588 on the same day for the annual Pro plan. Please refund the duplicate.',
   'Hannah Schmidt', 'hannah.schmidt@example.com', 'high', 'billing', 'new',
   3, NULL, NULL, NULL, 0,
   NULL, 0, NOW() - INTERVAL '3 hours 20 minutes', NOW() - INTERVAL '3 hours 20 minutes'),

  -- 3. Medium, answered in 30 minutes: SLA met
  (3, 'How do I export my invoices to CSV?',
   'Our accountant needs all 2025 invoices in a spreadsheet. Is there a bulk export?',
   'Priya Nair', 'priya.nair@lumenlabs.example', 'medium', 'how_to', 'open',
   4, NULL, NULL, NULL, 0,
   NOW() - INTERVAL '1 hour 30 minutes', 0, NOW() - INTERVAL '2 hours', NOW() - INTERVAL '1 hour 30 minutes'),

  -- 4. Low, waiting on the customer for a day
  (4, 'Request to change account owner email',
   'I am leaving the company and need to transfer ownership of our workspace to my colleague jordan@northwind.example.',
   'Marcus Bell', 'marcus.bell@northwind.example', 'low', 'other', 'pending',
   2, NULL, NULL, NOW() - INTERVAL '24 hours', 0,
   NOW() - INTERVAL '47 hours', 0, NOW() - INTERVAL '48 hours', NOW() - INTERVAL '24 hours'),

  -- 5. Urgent, answered fast, now waiting on device logs
  (5, 'Mobile app crashes when uploading photos',
   'The iOS app closes instantly when I pick more than three photos to attach to a job report. iPhone 15, latest app version.',
   'Elena Popescu', 'elena.popescu@fieldfix.example', 'urgent', 'bug', 'pending',
   3, NULL, NULL, NOW() - INTERVAL '2 hours', 0,
   NOW() - INTERVAL '4 hours 40 minutes', 0, NOW() - INTERVAL '5 hours', NOW() - INTERVAL '2 hours'),

  -- 6. Resolved three days ago
  (6, 'Dashboard charts not loading in Safari',
   'The analytics dashboard stays blank in Safari 17. Chrome works fine.',
   'Tom Whitaker', 'tom.whitaker@example.org', 'high', 'bug', 'resolved',
   4, NULL, NULL, NULL, 0,
   NOW() - INTERVAL '142 hours', 0, NOW() - INTERVAL '144 hours', NOW() - INTERVAL '72 hours'),

  -- 7. Closed 30 hours ago: can still be reopened (inside 72 hours)
  (7, 'Refund for unused seats',
   'We reduced our team from 12 to 8 people mid-cycle. Can we get a prorated refund for the 4 unused seats?',
   'Grace Liu', 'grace.liu@harborco.example', 'medium', 'billing', 'closed',
   2, NULL, NOW() - INTERVAL '30 hours', NULL, 0,
   NOW() - INTERVAL '117 hours', 0, NOW() - INTERVAL '120 hours', NOW() - INTERVAL '30 hours'),

  -- 8. Closed 10 days ago: can no longer be reopened
  (8, 'Where can I find API rate limits?',
   'What are the request limits for the public REST API on the Business plan?',
   'Ahmed Hassan', 'ahmed.hassan@devstack.example', 'low', 'how_to', 'closed',
   3, NULL, NOW() - INTERVAL '10 days', NULL, 0,
   NOW() - INTERVAL '475 hours', 0, NOW() - INTERVAL '20 days', NOW() - INTERVAL '10 days'),

  -- 9. Medium, unassigned for 10 hours: NEARING (75% of 12h = 9h)
  (9, 'Search results ignore date filter',
   'Filtering tickets by "last 30 days" in the search page still shows items from last year.',
   'Olivia Martins', 'olivia.martins@example.com', 'medium', 'bug', 'new',
   NULL, NULL, NULL, NULL, 0,
   NULL, 0, NOW() - INTERVAL '10 hours', NOW() - INTERVAL '10 hours'),

  -- 10. High, new this hour, with a collaborator: on track
  (10, 'Setting up SSO with Okta',
   'We want to enforce Okta SSO for all 40 users. Which SAML attributes do you need and is SCIM supported?',
   'Ben Carter', 'ben.carter@quantive.example', 'high', 'how_to', 'open',
   2, NULL, NULL, NULL, 0,
   NULL, 0, NOW() - INTERVAL '1 hour', NOW() - INTERVAL '40 minutes'),

  -- 11. Resolved, then archived
  (11, 'Invoice shows wrong VAT number',
   'Our VAT number on the October invoice is missing the country prefix (should be DE123456789).',
   'Lukas Becker', 'lukas.becker@example.de', 'low', 'billing', 'resolved',
   4, NOW() - INTERVAL '2 days', NULL, NULL, 0,
   NOW() - INTERVAL '428 hours', 0, NOW() - INTERVAL '18 days', NOW() - INTERVAL '2 days'),

  -- 12. Spam, archived without an answer
  (12, 'Free iPhone giveaway!!!',
   'Click here to claim your prize: totally-legit-prizes.example',
   'Prize Desk', 'winner@totally-legit-prizes.example', 'medium', 'other', 'new',
   NULL, NOW() - INTERVAL '23 hours', NULL, NULL, 0,
   NULL, 0, NOW() - INTERVAL '24 hours', NOW() - INTERVAL '23 hours'),

  -- 13. Urgent, unanswered for 50 minutes: NEARING (75% of 1h = 45m)
  (13, 'Card declined on plan upgrade',
   'Trying to upgrade to Business but our corporate Amex is declined with "card_not_supported". The card works elsewhere.',
   'Isabella Romano', 'isabella.romano@vetta.example', 'urgent', 'billing', 'open',
   4, NULL, NULL, NULL, 0,
   NULL, 0, NOW() - INTERVAL '50 minutes', NOW() - INTERVAL '35 minutes'),

  -- 14. Reopened after resolution (cycle 1); first answer took 6h: BREACHED again
  (14, 'Webhook deliveries failing intermittently',
   'About 1 in 10 webhook deliveries to our endpoint return a timeout in your logs, but our server shows no incoming request.',
   'Kenji Watanabe', 'kenji.watanabe@relaypay.example', 'high', 'bug', 'open',
   3, NULL, NULL, NULL, 0,
   NOW() - INTERVAL '90 hours', 1, NOW() - INTERVAL '96 hours', NOW() - INTERVAL '20 hours'),

  -- 15. Resolved about three and a half weeks ago
  (15, 'How to add team members to a workspace',
   'I am the admin but I cannot see an "Invite" button anywhere.',
   'Chloe Dubois', 'chloe.dubois@example.fr', 'medium', 'how_to', 'resolved',
   4, NULL, NULL, NULL, 0,
   NOW() - INTERVAL '596 hours', 0, NOW() - INTERVAL '25 days', NOW() - INTERVAL '24 days'),

  -- 16. Closed long ago
  (16, 'Cancel my account and delete data',
   'Please cancel our subscription and delete all stored data under GDPR.',
   'Samuel Adeyemi', 'samuel.adeyemi@example.co.uk', 'low', 'other', 'closed',
   2, NULL, NOW() - INTERVAL '38 days', NULL, 0,
   NOW() - INTERVAL '44 days', 0, NOW() - INTERVAL '45 days', NOW() - INTERVAL '38 days'),

  -- 17. Medium, paused twice while waiting on the customer: 9h10m active, NEARING
  --     (14h10m since creation - 2h earlier pause - 3h current pause)
  (17, 'Discount code not applied at renewal',
   'We were promised the LOYALTY20 discount at renewal but were charged full price.',
   'Fatima Zahra', 'fatima.zahra@cedarworks.example', 'medium', 'billing', 'pending',
   4, NULL, NULL, NOW() - INTERVAL '3 hours', 7200000,
   NULL, 0, NOW() - INTERVAL '14 hours 10 minutes', NOW() - INTERVAL '3 hours'),

  -- 18. Low, unanswered for 30 hours: BREACHED (target 24h)
  (18, 'Password reset email never arrives',
   'I requested a password reset three times. Nothing in inbox or spam.',
   'Ryan Gallagher', 'ryan.gallagher@example.net', 'low', 'how_to', 'new',
   2, NULL, NULL, NULL, 0,
   NULL, 0, NOW() - INTERVAL '30 hours', NOW() - INTERVAL '30 hours');

-- ---------------------------------------------------------------------------
-- Collaborators
-- ---------------------------------------------------------------------------
INSERT INTO ticket_collaborators (ticket_id, user_id, added_at) VALUES
  (5,  4, NOW() - INTERVAL '4 hours 10 minutes'),
  (6,  2, NOW() - INTERVAL '120 hours'),
  (10, 3, NOW() - INTERVAL '45 minutes'),
  (13, 2, NOW() - INTERVAL '40 minutes'),
  (14, 4, NOW() - INTERVAL '19 hours');

-- ---------------------------------------------------------------------------
-- Replies (public replies and internal notes)
-- ---------------------------------------------------------------------------
INSERT INTO ticket_replies (ticket_id, author_id, requester_author_name, body, is_internal, created_at) VALUES
  (1,  2, NULL, 'Reproduced on staging. Payment service logs show a null currency on orders created through the new checkout. Escalating to engineering.', TRUE, NOW() - INTERVAL '2 hours 45 minutes'),

  (3,  4, NULL, 'Hi Priya, go to Billing > Invoices, choose the date range and click "Export CSV". It includes every invoice in that range.', FALSE, NOW() - INTERVAL '1 hour 30 minutes'),

  (4,  2, NULL, 'Hi Marcus, for security we need this request confirmed from the current owner address. Please reply from marcus.bell@northwind.example and we will transfer ownership.', FALSE, NOW() - INTERVAL '47 hours'),
  (4,  NULL, 'Marcus Bell', 'Sorry, I am travelling. I will confirm from my work laptop tomorrow.', FALSE, NOW() - INTERVAL '30 hours'),
  (4,  2, NULL, 'Waiting for confirmation from the owner address before transferring.', TRUE, NOW() - INTERVAL '24 hours'),

  (5,  3, NULL, 'Hi Elena, thanks for the report. We are looking into it now. Could you tell us roughly how large the photos are?', FALSE, NOW() - INTERVAL '4 hours 40 minutes'),
  (5,  NULL, 'Elena Popescu', 'They are normal camera photos, about 4 MB each.', FALSE, NOW() - INTERVAL '4 hours 20 minutes'),
  (5,  4, NULL, 'Looks like the image picker loads full-resolution files into memory. Matches the iOS memory crash we saw last sprint.', TRUE, NOW() - INTERVAL '4 hours'),
  (5,  3, NULL, 'Could you send us the crash log from Settings > Privacy > Analytics Data? It will confirm the cause.', FALSE, NOW() - INTERVAL '2 hours'),

  (6,  4, NULL, 'Hi Tom, we have reproduced this in Safari 17 and are working on a fix.', FALSE, NOW() - INTERVAL '142 hours'),
  (6,  2, NULL, 'Root cause: chart library uses an unsupported regex lookbehind in Safari 17.0. Fix deployed in 4.12.1.', TRUE, NOW() - INTERVAL '74 hours'),
  (6,  4, NULL, 'The fix is live. Please hard-refresh the dashboard and let us know if it still happens.', FALSE, NOW() - INTERVAL '72 hours'),

  (7,  2, NULL, 'Hi Grace, I have issued a prorated refund of $96 for the 4 seats. It should appear within 5-10 business days.', FALSE, NOW() - INTERVAL '117 hours'),
  (7,  NULL, 'Grace Liu', 'Received, thank you!', FALSE, NOW() - INTERVAL '70 hours'),

  (8,  3, NULL, 'Hi Ahmed, the Business plan allows 600 requests per minute per workspace. Limits are listed at docs > API > Rate limits.', FALSE, NOW() - INTERVAL '475 hours'),

  (10, 3, NULL, 'I set up Okta SSO for another customer last month. We need NameID as email plus firstName and lastName attributes. SCIM is Business-plan only.', TRUE, NOW() - INTERVAL '40 minutes'),

  (11, 4, NULL, 'Hi Lukas, we have corrected the VAT number and reissued the October invoice. You can download it from Billing.', FALSE, NOW() - INTERVAL '428 hours'),

  (13, 2, NULL, 'Amex corporate cards need 3-D Secure enabled on our side for this region. Checking with the payments team.', TRUE, NOW() - INTERVAL '35 minutes'),

  (14, 3, NULL, 'Hi Kenji, sorry for the slow reply. We found a load balancer dropping some connections and have increased its timeout.', FALSE, NOW() - INTERVAL '90 hours'),
  (14, 3, NULL, 'Timeout increase deployed. Marking resolved.', FALSE, NOW() - INTERVAL '48 hours'),
  (14, NULL, 'Kenji Watanabe', 'It is happening again since this morning, about the same rate as before.', FALSE, NOW() - INTERVAL '20 hours'),
  (14, 4, NULL, 'Pulled delivery logs: failures all go through the eu-west-2 worker pool. Infra ticket INF-2291 opened.', TRUE, NOW() - INTERVAL '19 hours'),

  (15, 4, NULL, 'Hi Chloe, only workspace owners (not admins) can invite. Ask your owner to go to Settings > Members > Invite, or to make you an owner.', FALSE, NOW() - INTERVAL '596 hours'),

  (16, 2, NULL, 'Hi Samuel, your subscription is cancelled and a deletion request has been filed. All data will be removed within 30 days.', FALSE, NOW() - INTERVAL '44 days'),

  (17, 4, NULL, 'Called the customer: they will send the renewal invoice with the promised code.', TRUE, NOW() - INTERVAL '13 hours 10 minutes'),
  (17, NULL, 'Fatima Zahra', 'Attached is the renewal invoice. The code LOYALTY20 was in the email from your sales team.', FALSE, NOW() - INTERVAL '11 hours 10 minutes'),
  (17, 4, NULL, 'Asked sales to confirm the LOYALTY20 promise before refunding the difference.', TRUE, NOW() - INTERVAL '3 hours');

-- ---------------------------------------------------------------------------
-- Timeline events (append-only)
-- ---------------------------------------------------------------------------
INSERT INTO ticket_events (ticket_id, actor_id, event_type, old_value, new_value, details, created_at) VALUES
  -- 1
  (1, 1, 'created', NULL, NULL, 'Ticket created by Maya Patel and assigned to Liam Chen', NOW() - INTERVAL '3 hours'),
  (1, 2, 'status_changed', 'new', 'open', NULL, NOW() - INTERVAL '2 hours 50 minutes'),
  (1, 2, 'reply_added', NULL, NULL, 'Internal note added', NOW() - INTERVAL '2 hours 45 minutes'),
  -- 2
  (2, 1, 'created', NULL, NULL, 'Ticket created by Maya Patel and assigned to Sofia Rivera', NOW() - INTERVAL '3 hours 20 minutes'),
  -- 3
  (3, 4, 'created', NULL, NULL, 'Ticket created by Noah Kim', NOW() - INTERVAL '2 hours'),
  (3, 4, 'status_changed', 'new', 'open', NULL, NOW() - INTERVAL '1 hour 35 minutes'),
  (3, 4, 'reply_added', NULL, NULL, 'Public reply added', NOW() - INTERVAL '1 hour 30 minutes'),
  -- 4
  (4, 2, 'created', NULL, NULL, 'Ticket created by Liam Chen', NOW() - INTERVAL '48 hours'),
  (4, 2, 'status_changed', 'new', 'open', NULL, NOW() - INTERVAL '47 hours 5 minutes'),
  (4, 2, 'reply_added', NULL, NULL, 'Public reply added', NOW() - INTERVAL '47 hours'),
  (4, NULL, 'reply_added', NULL, NULL, 'Customer reply from Marcus Bell', NOW() - INTERVAL '30 hours'),
  (4, 2, 'reply_added', NULL, NULL, 'Internal note added', NOW() - INTERVAL '24 hours'),
  (4, 2, 'status_changed', 'open', 'pending', NULL, NOW() - INTERVAL '24 hours'),
  -- 5
  (5, 1, 'created', NULL, NULL, 'Ticket created by Maya Patel and assigned to Sofia Rivera', NOW() - INTERVAL '5 hours'),
  (5, 3, 'status_changed', 'new', 'open', NULL, NOW() - INTERVAL '4 hours 45 minutes'),
  (5, 3, 'reply_added', NULL, NULL, 'Public reply added', NOW() - INTERVAL '4 hours 40 minutes'),
  (5, NULL, 'reply_added', NULL, NULL, 'Customer reply from Elena Popescu', NOW() - INTERVAL '4 hours 20 minutes'),
  (5, 3, 'collaborator_added', NULL, '4', 'Noah Kim added as collaborator', NOW() - INTERVAL '4 hours 10 minutes'),
  (5, 4, 'reply_added', NULL, NULL, 'Internal note added', NOW() - INTERVAL '4 hours'),
  (5, 3, 'reply_added', NULL, NULL, 'Public reply added', NOW() - INTERVAL '2 hours'),
  (5, 3, 'status_changed', 'open', 'pending', NULL, NOW() - INTERVAL '2 hours'),
  -- 6
  (6, 1, 'created', NULL, NULL, 'Ticket created by Maya Patel and assigned to Noah Kim', NOW() - INTERVAL '144 hours'),
  (6, 4, 'status_changed', 'new', 'open', NULL, NOW() - INTERVAL '143 hours'),
  (6, 4, 'reply_added', NULL, NULL, 'Public reply added', NOW() - INTERVAL '142 hours'),
  (6, 1, 'collaborator_added', NULL, '2', 'Liam Chen added as collaborator', NOW() - INTERVAL '120 hours'),
  (6, 2, 'reply_added', NULL, NULL, 'Internal note added', NOW() - INTERVAL '74 hours'),
  (6, 4, 'reply_added', NULL, NULL, 'Public reply added', NOW() - INTERVAL '72 hours'),
  (6, 4, 'status_changed', 'open', 'resolved', NULL, NOW() - INTERVAL '72 hours'),
  -- 7
  (7, 2, 'created', NULL, NULL, 'Ticket created by Liam Chen', NOW() - INTERVAL '120 hours'),
  (7, 2, 'status_changed', 'new', 'open', NULL, NOW() - INTERVAL '118 hours'),
  (7, 2, 'reply_added', NULL, NULL, 'Public reply added', NOW() - INTERVAL '117 hours'),
  (7, NULL, 'reply_added', NULL, NULL, 'Customer reply from Grace Liu', NOW() - INTERVAL '70 hours'),
  (7, 2, 'status_changed', 'open', 'resolved', NULL, NOW() - INTERVAL '69 hours'),
  (7, 1, 'status_changed', 'resolved', 'closed', NULL, NOW() - INTERVAL '30 hours'),
  -- 8
  (8, 3, 'created', NULL, NULL, 'Ticket created by Sofia Rivera', NOW() - INTERVAL '20 days'),
  (8, 3, 'status_changed', 'new', 'open', NULL, NOW() - INTERVAL '476 hours'),
  (8, 3, 'reply_added', NULL, NULL, 'Public reply added', NOW() - INTERVAL '475 hours'),
  (8, 3, 'status_changed', 'open', 'resolved', NULL, NOW() - INTERVAL '11 days'),
  (8, 1, 'status_changed', 'resolved', 'closed', NULL, NOW() - INTERVAL '10 days'),
  -- 9
  (9, 1, 'created', NULL, NULL, 'Ticket created by Maya Patel (unassigned)', NOW() - INTERVAL '10 hours'),
  -- 10
  (10, 2, 'created', NULL, NULL, 'Ticket created by Liam Chen', NOW() - INTERVAL '1 hour'),
  (10, 2, 'status_changed', 'new', 'open', NULL, NOW() - INTERVAL '50 minutes'),
  (10, 1, 'collaborator_added', NULL, '3', 'Sofia Rivera added as collaborator', NOW() - INTERVAL '45 minutes'),
  (10, 3, 'reply_added', NULL, NULL, 'Internal note added', NOW() - INTERVAL '40 minutes'),
  -- 11
  (11, 4, 'created', NULL, NULL, 'Ticket created by Noah Kim', NOW() - INTERVAL '18 days'),
  (11, 4, 'status_changed', 'new', 'open', NULL, NOW() - INTERVAL '429 hours'),
  (11, 4, 'reply_added', NULL, NULL, 'Public reply added', NOW() - INTERVAL '428 hours'),
  (11, 4, 'status_changed', 'open', 'resolved', NULL, NOW() - INTERVAL '15 days'),
  (11, 1, 'archived', NULL, NULL, 'Ticket archived', NOW() - INTERVAL '2 days'),
  -- 12
  (12, 1, 'created', NULL, NULL, 'Ticket created by Maya Patel (unassigned)', NOW() - INTERVAL '24 hours'),
  (12, 1, 'archived', NULL, NULL, 'Archived as spam', NOW() - INTERVAL '23 hours'),
  -- 13
  (13, 1, 'created', NULL, NULL, 'Ticket created by Maya Patel and assigned to Noah Kim', NOW() - INTERVAL '50 minutes'),
  (13, 4, 'status_changed', 'new', 'open', NULL, NOW() - INTERVAL '45 minutes'),
  (13, 4, 'collaborator_added', NULL, '2', 'Liam Chen added as collaborator', NOW() - INTERVAL '40 minutes'),
  (13, 2, 'reply_added', NULL, NULL, 'Internal note added', NOW() - INTERVAL '35 minutes'),
  -- 14
  (14, 1, 'created', NULL, NULL, 'Ticket created by Maya Patel and assigned to Liam Chen', NOW() - INTERVAL '96 hours'),
  (14, 1, 'reassigned', '2', '3', 'Reassigned from Liam Chen to Sofia Rivera', NOW() - INTERVAL '92 hours'),
  (14, 3, 'status_changed', 'new', 'open', NULL, NOW() - INTERVAL '91 hours'),
  (14, 3, 'reply_added', NULL, NULL, 'Public reply added', NOW() - INTERVAL '90 hours'),
  (14, 3, 'reply_added', NULL, NULL, 'Public reply added', NOW() - INTERVAL '48 hours'),
  (14, 3, 'status_changed', 'open', 'resolved', NULL, NOW() - INTERVAL '48 hours'),
  (14, NULL, 'reply_added', NULL, NULL, 'Customer reply from Kenji Watanabe', NOW() - INTERVAL '20 hours'),
  (14, 3, 'status_changed', 'resolved', 'open', 'Reopened (breach cycle 1)', NOW() - INTERVAL '20 hours'),
  (14, 3, 'collaborator_added', NULL, '4', 'Noah Kim added as collaborator', NOW() - INTERVAL '19 hours'),
  (14, 4, 'reply_added', NULL, NULL, 'Internal note added', NOW() - INTERVAL '19 hours'),
  -- 15
  (15, 4, 'created', NULL, NULL, 'Ticket created by Noah Kim', NOW() - INTERVAL '25 days'),
  (15, 4, 'status_changed', 'new', 'open', NULL, NOW() - INTERVAL '597 hours'),
  (15, 4, 'reply_added', NULL, NULL, 'Public reply added', NOW() - INTERVAL '596 hours'),
  (15, 4, 'status_changed', 'open', 'resolved', NULL, NOW() - INTERVAL '24 days'),
  -- 16
  (16, 2, 'created', NULL, NULL, 'Ticket created by Liam Chen', NOW() - INTERVAL '45 days'),
  (16, 2, 'status_changed', 'new', 'open', NULL, NOW() - INTERVAL '1070 hours'),
  (16, 2, 'reply_added', NULL, NULL, 'Public reply added', NOW() - INTERVAL '44 days'),
  (16, 2, 'status_changed', 'open', 'resolved', NULL, NOW() - INTERVAL '40 days'),
  (16, 1, 'status_changed', 'resolved', 'closed', NULL, NOW() - INTERVAL '38 days'),
  -- 17
  (17, 1, 'created', NULL, NULL, 'Ticket created by Maya Patel and assigned to Noah Kim', NOW() - INTERVAL '14 hours 10 minutes'),
  (17, 4, 'status_changed', 'new', 'open', NULL, NOW() - INTERVAL '13 hours 50 minutes'),
  (17, 4, 'reply_added', NULL, NULL, 'Internal note added', NOW() - INTERVAL '13 hours 10 minutes'),
  (17, 4, 'status_changed', 'open', 'pending', NULL, NOW() - INTERVAL '13 hours 10 minutes'),
  (17, NULL, 'reply_added', NULL, NULL, 'Customer reply from Fatima Zahra', NOW() - INTERVAL '11 hours 10 minutes'),
  (17, NULL, 'status_changed', 'pending', 'open', 'Customer replied', NOW() - INTERVAL '11 hours 10 minutes'),
  (17, 4, 'reply_added', NULL, NULL, 'Internal note added', NOW() - INTERVAL '3 hours'),
  (17, 4, 'status_changed', 'open', 'pending', NULL, NOW() - INTERVAL '3 hours'),
  -- 18
  (18, 2, 'created', NULL, NULL, 'Ticket created by Liam Chen', NOW() - INTERVAL '30 hours');

-- ---------------------------------------------------------------------------
-- SLA alert acknowledgements
-- ---------------------------------------------------------------------------
-- Maya has already acknowledged the breach on ticket 1 (cycle 0), so it is hidden for her
-- but still shows for Liam. On ticket 14 the acknowledgements are for cycle 0; the ticket
-- was reopened (cycle 1) and breached again, so the alert shows again for both of them.
INSERT INTO sla_alert_acks (ticket_id, user_id, cycle_number, acknowledged_at) VALUES
  (1,  1, 0, NOW() - INTERVAL '1 hour 30 minutes'),
  (14, 1, 0, NOW() - INTERVAL '88 hours'),
  (14, 3, 0, NOW() - INTERVAL '89 hours');

-- Keep the SERIAL sequences ahead of the explicit ids above.
SELECT setval(pg_get_serial_sequence('users', 'id'), (SELECT MAX(id) FROM users));
SELECT setval(pg_get_serial_sequence('tickets', 'id'), (SELECT MAX(id) FROM tickets));
SELECT setval(pg_get_serial_sequence('ticket_replies', 'id'), (SELECT MAX(id) FROM ticket_replies));
SELECT setval(pg_get_serial_sequence('ticket_events', 'id'), (SELECT MAX(id) FROM ticket_events));
SELECT setval(pg_get_serial_sequence('sla_alert_acks', 'id'), (SELECT MAX(id) FROM sla_alert_acks));

COMMIT;
