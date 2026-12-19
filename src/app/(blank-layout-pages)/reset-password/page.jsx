import { canResetPassword } from '@/db/actions/passwordReset'
import ResetPassword from '@views/ResetPassword'
import { getServerMode } from '@core/utils/serverHelpers'

// The address holds the reset token, so it's never sent on as a referrer
export const metadata = {
  title: 'Reset Password',
  referrer: 'no-referrer'
}

// Outside (guest-only), so a link still works in a browser that's signed in
export default async function ResetPasswordPage( {searchParams} )
{
  const { token } = await searchParams
  const mode = await getServerMode()

  return <ResetPassword mode={mode} token={token} valid={await canResetPassword( token )} />
}
