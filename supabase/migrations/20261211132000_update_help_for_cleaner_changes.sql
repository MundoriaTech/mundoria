-- Update the stored Help Centre articles and preserve unrelated edits.

update public.help_articles
set body = replace(body,
    $help$Ratings feed into the cleaner's quality score, which customers see as a medallion rather than a number. Mundoria looks at patterns across bookings, not at one rating on its own. A Bad or Awful rating is held for 48 hours, so the cleaner can dispute it before it counts.
$help$,
    $help$Mundoria uses ratings to track the quality of completed cleans. A Bad or Awful rating is held for 48 hours, so the cleaner can dispute it before it counts.
$help$),
    updated_at = now()
where slug = 'rate-and-review';

update public.help_articles
set body = replace(body,
    $help$Yes, an honest rating helps. Once the booking is completed, choose **Leave a rating** on the booking. Mundoria uses ratings internally for fair medallion scoring. See [rating and reviewing a clean](/help/article/rate-and-review).
$help$,
    $help$Yes, an honest rating helps. Once the booking is completed, choose **Leave a rating** on the booking. Mundoria uses ratings to track cleaning quality. See [rating and reviewing a clean](/help/article/rate-and-review).
$help$),
    updated_at = now()
where slug = 'not-satisfied';

update public.help_articles
set body = replace(body,
    $help$Mundoria matches on the service you booked, your postcode, availability, reliability, distance and medallion level. Some services need a higher medallion level. Your booking is a request until a cleaner accepts it. You can then see their name, photo and medallion on the booking. See [Can I choose my cleaner on Mundoria?](/help/article/can-i-choose-my-cleaner).
$help$,
    $help$Mundoria matches on the service you booked, your postcode, availability, reliability and travel distance. Some specialist jobs require an approved skills assessment. Your booking is a request until a cleaner accepts it. You can then see their name and photo on the booking. See [Can I choose my cleaner on Mundoria?](/help/article/can-i-choose-my-cleaner).
$help$),
    updated_at = now()
where slug = 'who-are-mundoria-cleaners';

update public.help_articles
set body = replace(replace(body,
    $help$Matching looks at the service you booked, your postcode, availability, reliability, travel distance and medallion level. The cleaner then accepts or declines the request. Once they accept, you see their name, photo and medallion on the booking.
$help$,
    $help$Matching looks at the service you booked, your postcode, availability, reliability and travel distance. The cleaner then accepts or declines the request. Once they accept, you see their name and photo on the booking.
$help$),
    $help$After a cleaner accepts, their name, photo and medallion level appear on your booking. You can then message them about access and priorities.
$help$,
    $help$After a cleaner accepts, their name and photo appear on your booking. You can then message them about access and priorities.
$help$),
    updated_at = now()
where slug = 'can-i-choose-my-cleaner';

update public.help_articles
set body = replace(replace(body,
    $help$- Some services need a Silver or Gold medallion before they are offered to you.
$help$,
    $help$$help$),
    $help$
The medallion each service needs is listed in [How can I receive more job offers?](/help/article/get-more-jobs).
$help$,
    $help$$help$),
    updated_at = now()
where slug = 'services-and-areas';

update public.help_articles
set body = replace(body,
    $help$You receive a notification and an email saying you are approved. New cleaners start on the Silver medallion. A payout setup card then appears on your dashboard, so you can connect Stripe and get paid. [How do earnings and fees work?](/help/article/earnings-overview) explains what you earn per job.
$help$,
    $help$You receive a notification and an email saying you are approved. A payout setup card then appears on your dashboard, so you can connect Stripe and get paid. [How do earnings and fees work?](/help/article/earnings-overview) explains what you earn per job.
$help$),
    updated_at = now()
where slug = 'how-long-approval';

update public.help_articles
set body = replace(body,
    $help$For each job, you earn the booking price minus Mundoria's service fee. Your earnings are shown on every offer before you accept, and the Earnings page breaks each completed job into gross, commission and net.
$help$,
    $help$The standard cleaner rate is £13 per hour. When the booking includes supplies, you earn an extra £1.50 per hour for cleaning products and £2 per hour for cleaning equipment. Both supplements apply when both are booked. The same rates apply to approved extra time.
$help$),
    summary = replace(summary,
    $help$You earn the booking price minus Mundoria's service fee. Each offer shows your pay, and the Earnings page splits every job into gross, commission and net.$help$,
    $help$The standard cleaner rate is £13 per hour, plus £1.50 per hour for booked cleaning products and £2 per hour for booked equipment. Each offer shows your pay.$help$),
    updated_at = now()
where slug = 'earnings-overview';

update public.help_articles
set body = replace(body,
    $help$Mundoria sends you offers for jobs that match your services, areas, hours and medallion, and they appear under **Available** on your Jobs page. On the day, you follow the booking details and check in and out in the app, then the customer confirms the completed checklist.
$help$,
    $help$Mundoria sends you offers for jobs that match your services, areas and hours, and they appear under **Available** on your Jobs page. On the day, you follow the booking details and check in and out in the app, then the customer confirms the completed checklist.
$help$),
    updated_at = now()
where slug = 'job-offers-and-checklists';

update public.help_articles
set body = replace(body,
    $help$Accept only jobs you are sure you can attend, as explained in [How do I accept or decline a job?](/help/article/accept-or-decline-jobs). Keep your days and time off up to date. Your reliability also feeds your medallion, covered in [How do ratings and medallions work?](/help/article/reviews-and-ratings).$help$,
    $help$Accept only jobs you are sure you can attend, as explained in [How do I accept or decline a job?](/help/article/accept-or-decline-jobs). Keep your days and time off up to date. You can see your reliability on the [Performance page](/cleaner/performance).$help$),
    updated_at = now()
where slug = 'cancel-a-job';

update public.help_articles
set body = replace(body,
    $help$No. Tips and ratings are separate. Your rating comes from the score the customer chooses after the clean, as explained in [How do ratings and medallions work?](/help/article/reviews-and-ratings).
$help$,
    $help$No. Tips and ratings are separate. Your rating comes from the score the customer chooses after the clean, as explained in [How do ratings and performance work?](/help/article/reviews-and-ratings).
$help$),
    updated_at = now()
where slug = 'cleaner-tips';

update public.help_articles
set body = replace(replace(replace(replace(body,
    $help$After a clean, customers rate the visit as Excellent, Good, Fair, Bad or Awful and can add a comment. Ratings feed your monthly performance score, which sets your medallion: Bronze, Silver, Gold or Rose Gold.
$help$,
    $help$After a clean, customers rate the visit as Excellent, Good, Fair, Bad or Awful and can add a comment. Customer ratings are one part of your monthly performance score.
$help$),
    $help$Bad and Awful ratings are held for 48 hours before they affect your medallion score. You get a push notification and an email when this happens. To challenge one, open your [Performance page](/cleaner/performance), find **Ratings open for dispute** and tap **Dispute**. If you do not dispute it before the deadline, the rating is applied automatically.
$help$,
    $help$Bad and Awful ratings are held for 48 hours before they count toward your customer rating. You get a push notification and an email when this happens. To challenge one, open your [Performance page](/cleaner/performance), find **Ratings open for dispute** and tap **Dispute**. If you do not dispute it before the deadline, the rating is applied automatically.
$help$),
    $help$Your score and medallion are recalculated on the first day of each month, using the previous month. Your medallion can go up or down, and you get a notification when it changes.

## How do medallions work?
New cleaners start on Silver when Mundoria approves them. Each step up needs a higher score, a higher average rating and more completed jobs. Rose Gold also requires no no-shows. Some services are only offered at Silver or Gold, as listed in [How can I receive more job offers?](/help/article/get-more-jobs).
$help$,
    $help$Your monthly performance score is calculated on the first day of each month using the previous month's activity.
$help$),
    $help$Your dashboard shows your medallion, your rating, on-time rate, acceptance rate and visit streak. A cancellation or a missed visit sets the streak back to zero. The Performance page adds your monthly scores and reliability history.
$help$,
    $help$Your dashboard shows your visit streak. A cancellation or a missed visit sets the streak back to zero. The Performance page shows your rating, on-time rate, acceptance rate, monthly scores and reliability history.
$help$),
    title = replace(title,
    $help$How do ratings and medallions work?$help$,
    $help$How do ratings and performance work?$help$),
    summary = replace(summary,
    $help$Customers rate each clean from Excellent to Awful. Ratings, punctuality, acceptance and cancellations set your monthly score and your medallion.$help$,
    $help$Customers rate each clean from Excellent to Awful. Ratings, punctuality, acceptance and cancellations make up your monthly performance score.$help$),
    updated_at = now()
where slug = 'reviews-and-ratings';

update public.help_articles
set body = replace(replace(replace(body,
    $help$- Hold the medallion the service needs.
$help$,
    $help$- Have an approved skills assessment for specialist work if Mundoria has flagged their account for review.
$help$),
    $help$
## Which medallion does each service need?
| Minimum medallion | Services |
| --- | --- |
| Bronze | Regular and one-off house cleaning, office cleaning, retail and hospitality cleaning |
| Silver | Deep cleaning, same-day cleaning, short-let, holiday let and serviced accommodation cleaning, educational facility and communal area cleaning, pregnancy support and bereavement support |
| Gold | End of tenancy, move-in and move-out cleaning, post-construction cleaning, postpartum and hospital discharge cleaning |

[How do ratings and medallions work?](/help/article/reviews-and-ratings) explains how you move up.
$help$,
    $help$$help$),
    $help$3. Then cleaners with a higher medallion.
4. Then cleaners closer to the address.
$help$,
    $help$3. Then cleaners with a shorter journey to the address.
$help$),
    updated_at = now()
where slug = 'get-more-jobs';
