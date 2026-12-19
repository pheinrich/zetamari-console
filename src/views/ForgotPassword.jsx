'use client'

import { useState, useTransition } from 'react'

import Alert from '@mui/material/Alert'
import Button from '@mui/material/Button'
import TextField from '@mui/material/TextField'

import { requestPasswordReset } from '@/db/actions/passwordReset'
import AuthPage from './AuthPage'

export default function ForgotPassword( {mode} )
{
  const [email, setEmail] = useState( '' )
  const [result, setResult] = useState( null )
  const [isPending, startTransition] = useTransition()

  function submit( e )
  {
    e.preventDefault()

    startTransition( async () => {
      try
      {
        setResult( await requestPasswordReset( email ) )
      }
      catch
      {
        setResult( {error: 'Something went wrong. Please try again.'} )
      }
    } )
  }

  return (
    <AuthPage
      mode={mode}
      title='Forgot Password 🔒'
      subtitle='Enter your email and we&#39;ll send you a link to choose a new password'
    >
      {result?.success ? (
        <Alert severity='success'>
          If {email.trim()} has an account, a reset link is on its way. It works for an hour. Check your spam folder if you don&#39;t see it.
        </Alert>
      ) : (
        <form onSubmit={submit} className='flex flex-col gap-5'>
          {result?.error && <Alert severity='error'>{result.error}</Alert>}
          <TextField
            autoFocus
            fullWidth
            required
            type='email'
            autoComplete='username'
            label='Email'
            value={email}
            onChange={e => setEmail( e.target.value )}
          />
          <Button fullWidth variant='contained' type='submit' disabled={isPending}>
            {isPending ? 'Sending...' : 'Send reset link'}
          </Button>
        </form>
      )}
    </AuthPage>
  )
}
