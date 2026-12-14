# KWOMS Business Rules – Implementation Reference

These are the established project rules carried forward into the revised technical baseline. Do not alter them without owner approval.

## Membership and contributions
- New member contribution obligation starts in the calendar month of membership approval; no proration.
- One obligation per eligible member per calendar month.
- Partial payments and multiple future months paid in advance are supported.
- Members may select months. Unallocated amounts apply to earliest outstanding obligations.
- **Deterministic contribution & advance-credit precedence (`AUD-02`, approved 2026-12-13):** Untargeted payments apply chronologically to earliest outstanding obligations, then excess becomes untargeted advance credit. Explicitly targeted payments (`ContributionPaymentTarget` in `priorityOrder`) apply **only** to matching existing obligations first; verified amounts covering selected future months stay **strictly reserved** in `ContributionCredit` + `ContributionCreditTarget` (never diverted to unrelated earlier unpaid months), and only truly untargeted excess above all selected targets applies to earliest outstanding obligations.
- Initial designated contribution fund is `Regular Fund` (`POL-01`, approved 2026-12-13, prospectively configurable); initial monthly BDT rate is configured in Admin Settings before generating first M4 obligations (`POL-02`, approved 2026-12-13).
- Excess verified contribution amount becomes advance credit, not donation income.
- Contribution rate changes apply from the following calendar month; existing obligations keep their snapshots.
- No penalties, waivers or automatic suspension for unpaid contributions.
- Inactive/left members receive no new obligations from the following month; history and balances remain.
- Reminder schedule: 25th of current month, 5th and 15th of following month, Bangladesh time (`Asia/Dhaka`, UTC+6). These are reminders, not due dates. Deduplicate and record delivery attempts.

## Donations and payments
- Anyone may donate; donation does not create membership.
- Every donor has an internal donor record. Member donations link to the member's donor profile.
- Donor can choose public anonymity; administrator retains identity visibility.
- Donations target a permanent fund or active campaign. Each campaign belongs to exactly one permanent fund.
- Zakat donations only target Zakat Fund or a Zakat-linked campaign.
- Online payments are initialized and verified server-side. Browser redirect is not proof.
- Cash can be recorded by admin. Offline bank/MFS requires reference/proof and admin verification.
- Pending, failed, rejected or unverified payments do not affect confirmed balances.
- Verified online donations receive automatic receipts; verified offline donations receive admin-generated receipts.
- Verified contribution payments also receive receipts.
- Receipt history is `1..many` per donation or contribution payment (`ACTIVE | SUPERSEDED | CANCELLED`), with at most one `ACTIVE` receipt per source and a linear replacement chain (`POL-14A`, approved 2026-12-06; `POL-14B` approved 2026-12-13: format `KWOMS-YYYY-NNNNNN` with `SUPERSEDED`/`CANCELLED` replacement wording).
- Non-member donor receipt lookup uses expiring, revocable signed links + SMS OTP verification (`POL-15`, approved 2026-12-13); donor receipts and reminder notifications remain SMS/in-app only in V1 (`C-17`), while user login and fresh sensitive-action re-authentication support both Phone + SMS OTP and Email + Password (`POL-20`, approved 2026-12-13).

## Refunds
- Committee approval occurs outside the system; admin records decision, date and evidence/reference.
- Full and partial refunds are supported.
- Cumulative successful refunds cannot exceed original donation.
- Preserve original donation and receipt history. Only successful refund posts a fund debit.

## Funds and ledger
- Initial permanent funds: Regular Fund and Zakat Fund.
- Campaign donations are one income event credited to the linked permanent fund with campaign as reporting dimension.
- No transfers involving Zakat. Transfers only between eligible non-Zakat funds.
- Every expense belongs to exactly one permanent fund. Campaign-linked expenses must use the campaign's fund.
- Confirmed beneficiary assistance is modeled as a strict `1:1` `AssistanceRecord -> Expense` specialization (`category = BENEFICIARY_ASSISTANCE`), producing a single `ASSISTANCE` ledger debit while redacting beneficiary identities and private notes from member-facing expense views (`POL-04`, approved 2026-12-06).
- Block negative fund balances by default. Exceptional override requires committee approval, reason, evidence and fresh OTP.
- Admin may handle expenses up to BDT 5,000; above requires committee approval. Beneficiary assistance always requires committee approval. Splitting to bypass approval is prohibited (`POL-06`, approved 2026-12-13: 7-day `Asia/Dhaka` fund-level sum across non-committee `OPERATIONAL` + `OTHER` general/campaign `PENDING`+`CONFIRMED` expenses under fund row lock; any window crossing BDT 5,000 escalates to committee approval + `POL-05` evidence + `EXPENSE_COMMITTEE_CONFIRM` fresh OTP).
- Gateway fees are separate expenses; gross donation income and net settlement remain distinguishable (`POL-03A/B/C`, approved 2026-12-13: recorded on both online donations and online contributions; contractual settlement fees > BDT 5,000 exempt from committee pre-approval after `C-01` SQL fix; `Regular Fund` absorbs Zakat donation gateway fees).
- Opening balances are documented separately from operating-period income (`AUD-01`, approved 2026-12-13: mandatory `note` always; `evidence_file_id` mandatory for live opening balances once storage is active).
- Corrections use reversals/adjustments; no silent mutation or deletion of confirmed history (`AUD-01`, approved 2026-12-13: mandatory `reason` always; `evidence_file_id` mandatory for standalone non-reversal adjustments once storage is active, optional on linked reversals; `POL-05` unchanged).
- Manual reconciliation in V1.

## Beneficiary privacy
- Individual beneficiary records and documents are admin-only.
- Members may see approved aggregate assistance figures without identities.
- Beneficiary media private by default; selected photos may be public only with consent and approval.
- Documents are never public by default.

## Access and audit
- Members see other members' name and membership ID only.
- Member-visible financial information must redact anonymous donor identity, beneficiary data and private evidence.
- Exactly one active administrator in V1. No committee user accounts. Standard handover requires outgoing `ACTIVE` `ADMIN` + incoming nominee who is an existing `ACTIVE` `MEMBER` accepting via their own session and `ADMIN_HANDOVER` OTP (`C-15`, approved 2026-12-13).
- Fresh OTP or fresh Password re-verification (`POL-10`, `POL-20`) is required for configured sensitive admin actions.
- Audit sensitive financial, membership, security, publication, configuration and audit-access events. Never log OTPs, secrets or unnecessary personal data.
- Ordinary application flows cannot edit/delete audit history.

## Decisions that remain unresolved
See `DECISIONS_AND_OPEN_ITEMS.md`. A recommendation in a previous discussion is not an approved policy unless the owner explicitly confirms it.
