# Fraud reports and refunds

A customer can tell the bank that something is wrong with a payment they sent, and lock their own accounts in the same step. An investigator is told within about five seconds. They can ask for the money to be held where it landed, and then for it to be refunded.

## What happens

| Step | Who | What |
| ---: | --- | --- |
| 1 | Customer | Opens the payment and chooses **Report this payment**. Picks "I did not make this payment" or "I was tricked into making this payment", and can say what happened |
| 2 | Customer | Can lock their accounts. No money can leave them, but money can still come in. The lock is already ticked for a payment they did not make |
| 3 | Investigator | The bell rings. The alert shows what the customer said, how much is in the account that received the money, and how much has left it since |
| 4 | Investigator, then supervisor | One asks for a freeze on that account, the other approves it. From then on the money cannot be sent on |
| 5 | Investigator, then supervisor | One asks to refund what is left, the other approves it. The money goes back to the account it came from |
| 6 | Investigator, then supervisor | Unlock the customer's accounts in the same way, when it is safe |

The report and the refund also appear in the case and in the printed case report. All steps are in the audit log.

## Which alert a report goes to

The alert is about **the person who received the money**, because that is where the money is. A confirmed case raises the risk rating of the customer it is about, and that must not be the one who spoke up.

A report joins the open alert that already holds the payment, or else an open alert of the same person from the last seven days. Otherwise it raises a new one. The level becomes at least High. The score still comes from the rules and can be 0, because a payment can look normal and still be fraud.

If the money went to Harbor Bank, the alert is about the sender. ClearTrail has no customers there.

## How a refund works

A refund takes money out of the account that received the payment and puts it into the account the payment came from. It is a new entry in the books. The payment itself never changes, so the history still shows what happened.

The investigator chooses the amount: at most the payment, and at most what is left in the account. Everything is checked again when the supervisor approves, because things can change while a request waits. If the money is gone or the freeze has been lifted, nothing moves, and the supervisor can send the request back.

Both customers see a **Refund** in their history. The receiver does not see that there was a report, or who made it.

## Decisions

| Decision | Reason |
| --- | --- |
| The customer's lock works at once. Lifting it takes two members of staff | Making an account safer should not wait. A thief who has got into the account must not be able to undo the lock |
| The receiver's account is not frozen automatically | A report is a claim, not proof. Otherwise anybody could freeze a stranger's account by sending them money and reporting it |
| The receiver is not told about the report | A warned fraudster moves the money. A frozen account shows the same neutral text as any other restriction |
| The sender is not told that there is an alert | Customers never see alerts in ClearTrail |
| Each payment can be reported once, and only by the customer who sent it | Nobody else can speak for them |
| A refund needs a frozen account | Holding the money and giving it back are two decisions. Without a freeze, the money could also leave while the request waits |
| Each payment can be refunded once | The history stays easy to follow, and nobody can get back more than they sent. The database refuses a second refund too |
| A refund counts as nobody's own activity | The bank moves the money, not the customers. The rules, the ML score and the ring finder do not count it, so it cannot raise an alert |
| The account stays frozen after a refund | Whether it should be opened again is a separate question |

### Two exceptions to the PRD

BR-35 says that no restriction is applied or removed without approval. The customer's own lock is the one exception, in the safe direction only: it covers nobody's accounts but their own, and removing it still needs an approval.

If a request about one of those accounts was waiting for a supervisor, the lock cancels it, unless it asks for a full freeze.

BR-14 says that a debit freeze blocks money going out, and a full freeze blocks all movement. An approved refund is the only thing that can take money out of a frozen account. It can only go back to the account it came from.

## Compared with real banks

The Reserve Bank of India issued new [directions on fraudulent electronic payments](https://www.rbi.org.in/Scripts/NotificationUser.aspx?Id=13543) on 24 June 2026. They apply to payments made on or after 1 January 2027. This is how the project reads them. It is not legal advice.

| The directions | ClearTrail |
| --- | --- |
| Customers can report at any time, with a direct link in the bank's app (76G) | Every payment to somebody else has the button. There is no separate link on the home page |
| After a report, the bank takes prompt steps to prevent more unauthorised payments (76J) | The customer can lock their accounts while reporting |
| Fraud includes payments that the customer approved under coercion or duress (4(15A)) | "I was tricked" is a separate answer. The directions do not say clearly whether a payment made after a lie, without pressure, is covered |
| No loss for the customer if they report a third-party breach within five calendar days (76M). The bank has to prove that the customer is liable (76K) | Both times are recorded: when the payment was made and when it was reported. ClearTrail does not decide who bears the loss |
| The bank tells the customer to complain to the national cyber crime portal or helpline 1930 as well (76J) | Left out, because ClearTrail is a simulation |

For giving money back, the Home Ministry has a [procedure](https://mpsja.mphc.gov.in/Joti/pdf/LU/SOP%20FOR%20NCRP-CFCFRMS,%20CUSTODY,%20RESTORATION%20MONEY%20&%20GRIEVANCE%20REDRESSAL.pdf) of 2 January 2026. The bank that received the money puts it on hold (9.1). It does not decide alone to give it back. The police can direct that, after hearing the account holder and with the approval of a senior officer, or a court can (11). ClearTrail has no police and no court, so two members of the bank's staff stand in for them. Two more differences:

| The procedure | ClearTrail |
| --- | --- |
| The account holder is told, and gets up to 15 days to explain (11) | Nobody is told. The investigator writes down in the reason what they checked |
| Money of several victims that cannot be told apart is shared in proportion (5) | The form and the approval say how many other reported payments went into the account. The investigator chooses the amount |

CommBank customers can [message the bank in the app](https://www.commbank.com.au/support/security/how-to-report-a-scam.html) at any time and lock a card there themselves. ClearTrail has no cards, so the lock is on the account.

## Limits

- **Only what is left can be refunded.** The bank adds nothing of its own. Money that was sent on is not followed to the next account.
- **There is one refund for each payment.** If more money comes in later, the rest cannot be refunded.
- **Money at Harbor Bank cannot be checked, frozen or refunded.**
- **Cash cannot be reported**, and neither can a transfer between a customer's own accounts.
- **The lock is offered only while reporting a payment.** There is no lock button on the Accounts page.
- **The customer gets little news.** They see that they reported the payment and when, and a refund once it has been made. They do not see that one was asked for or sent back. They cannot change or withdraw a report.
- **An alert with score 0 comes after the other High alerts** in the queue. The rule filter has "Payment reported as fraud" to list these alerts.

## Where the code is

| Part | File |
| --- | --- |
| API: `POST /api/v1/transactions/:id/report` | `apps/api/src/routes/payment-reports.ts` |
| Which payments can be reported, and what staff see | `apps/api/src/monitoring/payment-reports.ts` |
| Locking a customer's accounts | `apps/api/src/banking/customer-lock.ts` |
| API: `POST /api/v1/transactions/:id/refund-requests`, and the refund itself | `apps/api/src/routes/refunds.ts` |
| What the database refuses, such as a second refund | `apps/api/src/db/migrations/0019_refunds.ts` |
| The customer's form | `apps/web/src/components/ReportPayment.tsx` |
| The report in an alert or case | `apps/web/src/components/ReportedPayment.tsx` |
| The refund in an alert or case, and its form | `apps/web/src/components/PaymentRefund.tsx` |
| Tests | `apps/api/test/payment-reports.test.ts`, `apps/api/test/refunds.test.ts`, and the `.test.tsx` files beside the components and pages |
