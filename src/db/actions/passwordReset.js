'use server'

import { after } from 'next/server'

import bcrypt from 'bcryptjs'
import { Op } from 'sequelize'

import Person from '@/db/models/Person'
import { canSendEmail, sendEmail } from '@/libs/email'
import { createResetToken, isResetTokenValid, RESET_MINUTES, resetTokenPersonId } from '@/libs/passwordResetToken'

// Forgot Password. Unlike the other actions these run signed out, so
// they're careful about what they give away: asking for a link answers the
// same, and as fast, whether or not anyone has that email.

const MIN_PASSWORD_LENGTH = 8

// Only people who can log in, as in api/login/route.js
const CAN_LOG_IN = {password: {[Op.ne]: null}}

export async function requestPasswordReset( email )
{
  const address = typeof email === 'string' ? email.trim() : ''

  if( !address )
    return {error: 'Please enter your email'}

  // Never the request's own Host header, which a sender can forge
  const appUrl = process.env.NEXT_PUBLIC_APP_URL?.replace( /\/$/, '' )

  if( !canSendEmail() || !appUrl )
  {
    console.error( 'Password reset: OUTBOUND_EMAIL_* or NEXT_PUBLIC_APP_URL is not set' )

    return {error: 'The console can\'t send email right now. Ask another user to set a new password for you on the Users page.'}
  }

  after( async () => {
    try
    {
      const person = await Person.findOne( {where: {...CAN_LOG_IN, email: address}} )

      if( !person )
        return

      await sendEmail( {
        to: person.email,
        subject: 'Reset your Zetamari Console password',
        text: [
          `Hi${person.firstName ? ` ${person.firstName}` : ''},`,
          'Someone asked to reset the password for your Zetamari Console account. To choose a new one, open this link:',
          `${appUrl}/reset-password?token=${createResetToken( person )}`,
          `It works once, for the next ${RESET_MINUTES} minutes. If you didn't ask for this, ignore this email and your password stays the same.`,
        ].join( '\n\n' ),
      } )
    }
    catch( error )
    {
      console.error( 'Password reset email failed:', error )
    }
  } )

  return {success: true}
}

async function personForToken( token )
{
  const id = resetTokenPersonId( token )
  const person = id && await Person.findOne( {where: {...CAN_LOG_IN, id}} )

  return person && isResetTokenValid( token, person ) ? person : null
}

export async function canResetPassword( token )
{
  return Boolean( await personForToken( token ) )
}

export async function resetPassword( token, password )
{
  if( typeof password !== 'string' || password.length < MIN_PASSWORD_LENGTH )
    return {error: `Password must be at least ${MIN_PASSWORD_LENGTH} characters long`}

  const person = await personForToken( token )

  if( !person )
    return {expired: true}

  // Only if the password is still the one the link was made for, so two
  // uses at once can't both succeed. Hashed here, as in updateUser().
  const [changed] = await Person.update(
    {password: await bcrypt.hash( password, 10 )},
    {where: {id: person.id, password: person.password}} )

  return changed ? {success: true} : {expired: true}
}
