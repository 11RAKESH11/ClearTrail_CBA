# Warning before unusual payments

Before a customer sends a payment that is unusual for them, ClearTrail says why and asks one question. If they choose **Do not pay**, nothing is sent. If they still want to pay, they can. The customer always decides.

Other safeguards in ClearTrail start after the money has left. This one works before it does. That matters, because in most payment frauds in India the victims now approve the payment themselves, according to the [Reserve Bank](https://rbi.org.in/Scripts/PublicationsView.aspx?id=23810).

## What the customer sees

1. The customer fills in a transfer to a saved payee and chooses **Review transfer**.
2. If the payment is unusual, the review says why. For example: "The most you have sent to this account before is ₹2,185.00."
3. It asks "Is one of these true?" and gives advice that fits the answer.
4. **Do not pay** is the main button. **Pay anyway** works once the question is answered.
5. After **Do not pay**, the customer sees that nothing was sent, that the money is still in the account, and what to do next.

| Answer | How this kind of scam begins | The advice |
| --- | --- | --- |
| Somebody told me that my money is in danger, or that I must pay a fine | A false bank or police officer | This is almost certainly a scam. End the call and do not pay |
| I was promised a profit, a job, a loan or a prize | A false investment, or a fee that must be paid first | This is very likely a scam. Do not pay, even after earlier payments |
| I am buying something from a person I have not met | A seller who never sends the goods | You may not get this money back. See what you buy before you pay |
| Somebody I know wrote from a new number, or sent new bank details | A stranger who uses a friend's name | Call them on the number you already had |
| None of these | | Pay only if you are sure who gets the money |

If the [payee name check](payee-name-check.md) also found a wrong name, both appear in one warning. A wrong name alone also offers **Do not pay**, without the question.

## When it warns

ClearTrail adds up what this payee got from the customer in the last 7 days, together with the new payment. It warns when:

- **the payee is new**, and the sum reaches the customer's limit. A payee is new until 7 days after the first payment
- **the payee is known**, the sum reaches the limit, and it is at least 10 times the most this payee ever got in one payment
- **the customer has reported a payment to this payee as fraud**, whatever the amount

The limit is a quarter of the monthly income the customer declared, about a week's pay. It is never below ₹2,000 or above ₹10,000.

For a customer who declared ₹60,000 a month, the limit is ₹10,000:

| Payment | Warning | Why |
| --- | --- | --- |
| ₹9,000 to a new payee | No | Below the limit |
| ₹12,000 to a new payee | Yes | A large amount for somebody new |
| ₹6,000 to a new payee, and ₹6,000 more the next day | On the second | The two are added up |
| ₹15,000 rent to the same landlord as every month | No | Usual for this payee |
| ₹25,000 to a payee who never got more than ₹2,000 | Yes | More than 10 times as much |
| ₹100 to a payee they reported | Yes | They said it was fraud |

Transfers between the customer's own accounts are never questioned. Neither is a payment that cannot be made anyway, for example because the balance is too low.

## What staff see

- **In an alert**, below the payment: that the payer was warned, why, and which answer they gave.
- **On the dashboard**: how many payments were stopped after a warning, such as "5 of 12". A payment counts as stopped if it was not made after the warning.

A warning does not create an alert or change a score. Each one is in the audit log.

## How well it works

### Test plan

The rule and its numbers were chosen on practice banks. The five pass marks below were fixed before the test, and the test was run once, on new banks.

**Data.** Simulated banks with 600 customers each and six months of payments. In each bank, 30 customers fall for a scam, five for each of six kinds. Another 30 make a genuine payment that looks much the same, such as a deposit for a new home. About 515 only live their ordinary life. They show how often people are warned without a reason.

| Use | Banks |
| --- | --- |
| Choosing the rule and its numbers | `scams-dev-1` to `scams-dev-8` |
| Final test, run once | `scams-test-1` to `scams-test-12`, with 360 scams |

### Results

The final test was run on 24 December 2026. The full output is in [payment-warning-results.json](payment-warning-results.json).

**Decision: the rule met all five pass marks.**

| Pass mark | Result |
| --- | --- |
| An ordinary customer gets at most 4 warnings a year | Met: 3.4 |
| At least 5 in 6 scams get a warning | Met: 91% |
| Victims with an income below ₹30,000 a month are warned before at least 70% of their loss, on average | Met: 79% |
| More scams get a warning than with the AI model | Met: 91% against 88% |
| At least 75% of patient scams get a warning. These scammers ask for a small payment first and wait | Met: 89% |

Compared with other rules on the same banks:

| Rule | Warnings a year | Warnings in the first month | Scams with a warning | Loss after a warning, on average | The same, for small incomes |
| --- | ---: | ---: | ---: | ---: | ---: |
| **The chosen rule** | 3.4 | 1.1 | 91% | 86% | 79% |
| The same, with a limit of ₹10,000 for everybody | 3.1 | 1.0 | 86% | 81% | 57% |
| Every new payee | 6.1 | 12.0 | 99% | 99% | 100% |
| Every payment of ₹10,000 or more | 11.0 | 0.9 | 81% | 77% | 55% |
| The AI model, for new payees | 3.5 | 1.9 | 88% | 85% | 80% |

"Loss after a warning" is the part of a victim's loss that was still to be sent when the first warning appeared. It is what a warning could save, not what it does save. That depends on whether the customer stops.

| Scam | With a warning | Genuine payment that looks much the same | With a warning |
| --- | ---: | --- | ---: |
| Safe account | 100% | New home | 98% |
| Account taken over | 100% | Hospital bills | 82% |
| Friend on a new number | 95% | Helping a friend | 65% |
| Investment | 93% | Wedding | 97% |
| Fake seller | 82% | Big purchase | 100% |
| Fee for a job or loan | 75% | Course fees | 100% |

### What the test showed

- **Genuine large payments get the question too, 90% of them.** From the payments alone, nobody can tell a deposit for a new home from a scam. The customer knows what the bank does not. This is why ClearTrail asks and never blocks.
- **The limit has to follow the income.** With ₹10,000 for everybody, victims with a small income would be warned before only 57% of their loss.
- **A scammer can wait until a new payee looks known.** Without the second part of the rule, all of these patient scams would pass without a warning. With it, 89% get one.
- **The AI model did about as well.** The difference of 3 points can be chance. The rule was chosen because one sentence explains it to the customer, and the model's score does not.
- **Warning before every new payee finds almost every scam,** but a new customer would get 12 warnings in the first month. People stop reading warnings that appear all the time.
- **Small fees are the hardest to catch,** because they stay below the limit.

The first aim was about 2 warnings a year. The rule ended at 3.4, because the lower limit for small incomes and the part against patient scammers were worth the extra ones.

### Other numbers tried on the practice banks

| Change | Warnings a year | Scams with a warning |
| --- | ---: | ---: |
| None: the chosen numbers | 3.3 | 92% |
| Limit of 10% of the income instead of 25% | 3.8 | 97% |
| Highest limit of ₹20,000 instead of ₹10,000 | 2.8 | 84% |
| Adding up 1 day instead of 7 | 3.1 | 77% |
| 5 times instead of 10 times, for known payees | 3.8 | 94% |
| Only if it is also the customer's largest payment in 90 days | 2.0 | 68% |

## Why it is built this way

| Decision | Reason |
| --- | --- |
| It warns and never blocks | Most unusual payments are genuine |
| It says why, with the customer's own numbers | [Generic warnings are ignored](https://www.which.co.uk/policy-and-insight/article/the-psychology-of-scams-aizJj8F0E4rY). A fact about their own account is harder to dismiss |
| One short question instead of a long text | The British regulator's [advice on warnings](https://www.psr.org.uk/media/efpdiwpk/using-behavioural-economics-to-understand-and-prevent-app-fraud.pdf) is that less is more, with a clear next step |
| **Do not pay** is the main button | In a [British study](https://www.nottingham.ac.uk/cedex/documents/papers/cedex-discussion-paper-2023-08.pdf) with 8,958 adults, warnings only for risky payments, with clear buttons to stop, cut the share who paid a fraudster from 22% to 4%. Genuine payments fell only from 57% to 50% |
| It never hints at what the bank knows about the payee | The payer could be working with them. The answer is the same if the payee's account is frozen |
| If the check fails, the customer can pay without it | A broken helper must not stop people from paying their rent |
| The question comes with every warning, also to customers who answered before | Each payment is a new decision |

## Compared with real banks

- **India.** In April 2026 the Reserve Bank published a [discussion paper](https://rbi.org.in/Scripts/PublicationsView.aspx?id=23810) on safeguards in digital payments. It is a proposal, not a rule. Payments above ₹10,000 are about 45% of the reported fraud cases, but about 98.5% of the money. One idea is to hold payments of ₹10,000 or more to a person for an hour. If the payment is unusual, the bank would tell the customer why, and make it if they still want to. ClearTrail does the second part, before the payment, and does not hold it.
- **Australia.** CommBank [asks customers questions](https://www.commbank.com.au/articles/newsroom/2024/11/CommBank-new-anti-scam-security-features.html) before some unusual first payments, and can [hold a first payment](https://www.commbank.com.au/personal/support/security.html) for up to 24 hours.

## Limits

- **All figures come from simulated banks.** They show how the rule behaves, not how real customers or scammers do. Whether people stop after the warning was not tested here. Only the British study says something about that.
- **In the simulation, every scam goes to somebody the victim had never paid before.** The same people wrote the scams and the rule.
- **Real scams are often smaller.** More than half of the cases reported in India are ₹10,000 or less, so in real life more of them would stay below the limit.
- **A patient scammer can still get through** by raising the amounts slowly, or by staying below the limit.
- **It does not stop a thief who is signed in as the customer.** They can choose Pay anyway. The alerts and the [fraud report](fraud-reports.md) are there for that.
- **The bank does not learn the answer of somebody who stops.** Only the warning is kept.
- **New customers get about one warning in their first month,** because every payee is new to them.
- One customer can have 60 payments checked in an hour. After that, payments go on without the check.

## Where the code is

| Part | File |
| --- | --- |
| The rule, the answers and all numbers | `packages/core/src/payment-warning.ts` |
| API: `POST /api/v1/transfers/checks` | `apps/api/src/routes/payment-warnings.ts` |
| Keeping the warning with the payment | `apps/api/src/banking/posting.ts` |
| Table `payment_warnings` | `apps/api/src/db/migrations/0020_payment_warnings.ts` |
| The customer's question, and the note for staff | `apps/web/src/components/PaymentWarning.tsx` |
| Simulated banks with scams | `apps/api/src/ml/scam-data.ts` |
| Comparing the rules | `apps/api/src/ml/payment-warning-experiment.ts` |
| Tests | `packages/core/src/payment-warning.test.ts`, `apps/api/test/payment-warnings.test.ts`, `apps/api/test/payment-warning-experiment.test.ts`, `apps/web/src/components/PaymentWarning.test.tsx` |

## Reproduce

Run from the repository root. No Python or database is needed. Each command takes about a minute.

```sh
npm run ml:warnings -w @cleartrail/api -- practice
npm run ml:warnings -w @cleartrail/api -- test --output ../../docs/payment-warning-results.json
```

`practice` prints the comparison with other numbers. `test` refuses to run if the result file already exists.
