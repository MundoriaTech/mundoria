update public.help_articles
set body = replace(
      body,
      'The standard cleaner rate is £13 per hour.',
      'The standard base rate is £13 per hour for most services and £16 per hour for Deep Cleaning.'
    ),
    summary = replace(
      summary,
      'The standard cleaner rate is £13 per hour, plus £1.50 per hour for booked cleaning products and £2 per hour for booked equipment.',
      'Base pay is £13 per hour for most services and £16 per hour for Deep Cleaning. Booked products add £1.50 per hour and booked equipment adds £2 per hour.'
    ),
    updated_at = now()
where slug = 'earnings-overview';
