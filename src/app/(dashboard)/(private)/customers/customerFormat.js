// acceptsEmailMarketing is tri-state (true/false/null="unknown" - see the
// Customer model's doc comment and the 20260815000000-customer-company-
// and-marketing.js migration).
export function emailMarketingLabel( acceptsEmailMarketing )
{
  if( true === acceptsEmailMarketing )
    return 'Opted In'

  if( false === acceptsEmailMarketing )
    return 'Opted Out'

  return 'Unknown'
}
