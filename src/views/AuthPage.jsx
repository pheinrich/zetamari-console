'use client'

// Next Imports
import Link from 'next/link'

// MUI Imports
import Typography from '@mui/material/Typography'

// Third-party Imports
import classnames from 'classnames'

// Component Imports
import Logo from '@components/layout/shared/Logo'
import Illustrations from '@components/Illustrations'

// Hook Imports
import { useImageVariant } from '@core/hooks/useImageVariant'
import { useSettings } from '@core/hooks/useSettings'

// The frame of the Forgot Password and Reset Password pages: illustration
// on the left; logo, title and `children` on the right.
export default function AuthPage( {mode, title, subtitle, children} )
{
  const { settings } = useSettings()
  const authBackground = useImageVariant( mode, '/images/pages/auth-v2-mask-light.png', '/images/pages/auth-v2-mask-dark.png' )

  const characterIllustration = useImageVariant(
    mode,
    '/images/illustrations/auth/v2-forgot-password-light.png',
    '/images/illustrations/auth/v2-forgot-password-dark.png',
    '/images/illustrations/auth/v2-forgot-password-light-border.png',
    '/images/illustrations/auth/v2-forgot-password-dark-border.png'
  )

  return (
    <div className='flex bs-full justify-center'>
      <div
        className={classnames(
          'flex bs-full items-center justify-center flex-1 min-bs-[100dvh] relative p-6 max-md:hidden',
          {'border-ie': settings.skin === 'bordered'}
        )}
      >
        <div className='plb-12 pis-12'>
          <img src={characterIllustration} alt='' className='max-bs-[500px] max-is-full bs-auto' />
        </div>
        <Illustrations
          image1={{src: '/images/illustrations/objects/tree-2.png'}}
          image2={null}
          maskImg={{src: authBackground}}
        />
      </div>
      <div className='flex justify-center items-center bs-full bg-backgroundPaper !min-is-full p-6 md:!min-is-[unset] md:p-12 md:is-[480px]'>
        <Link href='/' className='absolute block-start-5 sm:block-start-[38px] inline-start-6 sm:inline-start-[38px]'>
          <Logo />
        </Link>
        <div className='flex flex-col gap-5 is-full sm:is-auto md:is-full sm:max-is-[400px] md:max-is-[unset]'>
          <div>
            <Typography variant='h4'>{title}</Typography>
            <Typography className='mbs-1'>{subtitle}</Typography>
          </div>
          {children}
          <Typography className='flex justify-center items-center' color='primary.main'>
            <Link href='/login' className='flex items-center'>
              <i className='ri-arrow-left-s-line' />
              <span>Back to Login</span>
            </Link>
          </Typography>
        </div>
      </div>
    </div>
  )
}
