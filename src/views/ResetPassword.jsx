'use client'

import { useState, useTransition } from 'react'

import Link from 'next/link'

import Alert from '@mui/material/Alert'
import Button from '@mui/material/Button'
import TextField from '@mui/material/TextField'

import { resetPassword } from '@/db/actions/passwordReset'
import AuthPage from './AuthPage'

// Where a Forgot Password link leads. `valid` is whether the link still
// worked as the page opened; it's checked again on saving.
export default function ResetPassword( {mode, token, valid} )
{
  const [password, setPassword] = useState( '' )
  const [again, setAgain] = useState( '' )
  const [error, setError] = useState( null )
  const [state, setState] = useState( valid ? 'ready' : 'expired' )
  const [isPending, startTransition] = useTransition()

  function submit( e )
  {
    e.preventDefault()

    if( password !== again )
      return setError( 'The two passwords don\'t match' )

    setError( null )

    startTransition( async () => {
      try
      {
        const result = await resetPassword( token, password )

        if( result.error )
          setError( result.error )
        else
          setState( result.success ? 'done' : 'expired' )
      }
      catch
      {
        setError( 'Something went wrong. Please try again.' )
      }
    } )
  }

  return (
    <AuthPage mode={mode} title='Reset Password 🔒' subtitle='Choose a new password for your account'>
      {state === 'done' && (
        <>
          <Alert severity='success'>Your password has been changed.</Alert>
          <Button fullWidth variant='contained' component={Link} href='/login'>Log In</Button>
        </>
      )}
      {state === 'expired' && (
        <>
          <Alert severity='warning'>This link has expired or was already used.</Alert>
          <Button fullWidth variant='contained' component={Link} href='/forgot-password'>Get a new link</Button>
        </>
      )}
      {state === 'ready' && (
        <form onSubmit={submit} className='flex flex-col gap-5'>
          {error && <Alert severity='error'>{error}</Alert>}
          <TextField
            autoFocus
            fullWidth
            required
            type='password'
            autoComplete='new-password'
            label='New password'
            helperText='At least 8 characters'
            value={password}
            onChange={e => setPassword( e.target.value )}
          />
          <TextField
            fullWidth
            required
            type='password'
            autoComplete='new-password'
            label='New password again'
            value={again}
            onChange={e => setAgain( e.target.value )}
          />
          <Button fullWidth variant='contained' type='submit' disabled={isPending}>
            {isPending ? 'Saving...' : 'Change password'}
          </Button>
        </form>
      )}
    </AuthPage>
  )
}
