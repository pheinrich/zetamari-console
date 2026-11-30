// How People are named, shared by server and browser. As a customer,
// someone goes by their company when they have one; as an individual
// (staff, event participants, class attendees), by their own name.
// Almost every field is optional (see the 20260807000000-customers.js
// migration), so both fall back to email, then phone, then a generic
// label, rather than ever coming out blank.

const companyOf = person => person?.company?.trim() || null

// Their own name, or null
export function personName( person )
{
  return [person?.firstName, person?.lastName].map( s => s?.trim() ).filter( Boolean ).join( ' ' ) || null
}

const fallback = person => person?.email || person?.phone || `Customer #${person?.id ?? ''}`

export function customerDisplayName( customer )
{
  return companyOf( customer ) ?? personName( customer ) ?? fallback( customer )
}

// The person behind a customer shown by company; null when there's no
// company (customerDisplayName() is already their name) or no name.
export function customerContactName( customer )
{
  return companyOf( customer ) ? personName( customer ) : null
}

// Both: "Company — Person". For pickers (which search their labels),
// sort values, and anywhere a company's contacts must be
// told apart. Search a table by the two separately, not by this.
export function customerFullName( customer )
{
  return [customerDisplayName( customer ), customerContactName( customer )].filter( Boolean ).join( ' — ' )
}

export function personDisplayName( person )
{
  return personName( person ) ?? companyOf( person ) ?? fallback( person )
}
