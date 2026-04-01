# Expense Tracker Bot

## What This Is

An n8n workflow-based personal expense tracker that uses a Telegram bot as the interface. Users send screenshots of UPI payment apps (GPay, PhonePe, Paytm) or paper receipts to the bot, which uses AI vision to extract expense details and logs them to Google Sheets after user confirmation.

## Core Value

Effortless expense logging — snap a screenshot, confirm the details, done. No manual data entry.

## Requirements

### Validated

(None yet — ship to validate)

### Active

- [ ] Telegram bot receives screenshot messages
- [ ] GPT-5.1 mini extracts amount, merchant, date, and category from screenshots
- [ ] AI auto-categorizes expenses (food, transport, bills, entertainment, etc.)
- [ ] Bot replies with extracted data for user confirmation
- [ ] User can edit specific fields before approving
- [ ] Approved entries are logged to Google Sheets
- [ ] Handles UPI payment app screenshots (GPay, PhonePe, Paytm)
- [ ] Handles paper receipt photographs
- [ ] Monthly expense summary sent via Telegram (totals by category)

### Out of Scope

- Manual text-based expense entry — screenshot-only for v1
- Multiple user support — personal use only
- Budget alerts or spending limits — analyze in Google Sheets
- Bank statement CSV imports — screenshot workflow only
- Mobile app — Telegram is the interface

## Context

- n8n is the workflow automation platform (self-hosted or cloud)
- Telegram Bot API for input/output interface
- OpenAI GPT-5.1 mini for vision-based receipt/screenshot parsing
- Google Sheets API for data storage
- Primary screenshot sources: Indian UPI payment apps (GPay, PhonePe, Paytm) and paper receipts
- Currency: likely INR given UPI focus

## Constraints

- **Platform**: n8n workflow — all logic lives in n8n nodes, no custom application code
- **AI Model**: OpenAI GPT-5.1 mini — balance of cost and vision capability
- **Interface**: Telegram bot — no web UI or mobile app
- **Storage**: Google Sheets — no database

## Key Decisions

| Decision | Rationale | Outcome |
|----------|-----------|---------|
| Telegram as interface | Already on phone, no extra app needed | -- Pending |
| GPT-5.1 mini for OCR | Cost-effective vision model, good at structured extraction | -- Pending |
| Google Sheets for storage | Easy to view, filter, chart — no DB setup needed | -- Pending |
| Confirmation before logging | Prevents bad data from OCR errors | -- Pending |
| AI auto-categorization | Simpler than maintaining fixed category list | -- Pending |

---
*Last updated: 2026-02-16 after initialization*
