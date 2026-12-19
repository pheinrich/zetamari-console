import { Op } from 'sequelize'

import Person from '@/db/models/Person'

// The User (a Person with a password, as on the Users page) a Google
// account belongs to, by its verified email; null if none. Anyone can have
// a Google account, so this is what decides who gets in with one.
export async function userForGoogleProfile( profile )
{
  if( !profile?.email || profile.email_verified !== true )
    return null

  return Person.findOne( {where: {email: profile.email, password: {[Op.ne]: null}}} )
}
