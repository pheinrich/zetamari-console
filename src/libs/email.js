import { SendEmailCommand, SESv2Client } from '@aws-sdk/client-sesv2'

// Email the console sends, through Amazon SES (zetamari.com is verified
// there). The IAM user (OUTBOUND_EMAIL_AWS_*, not the AWS_* names Vercel
// reserves) needs only ses:SendEmail.
export function canSendEmail()
{
  return Boolean( process.env.OUTBOUND_EMAIL_FROM && process.env.OUTBOUND_EMAIL_AWS_ACCESS_KEY_ID && process.env.OUTBOUND_EMAIL_AWS_SECRET_ACCESS_KEY )
}

export async function sendEmail( {to, subject, text} )
{
  const client = new SESv2Client( {
    region: process.env.OUTBOUND_EMAIL_AWS_REGION || 'us-west-2',
    credentials: {
      accessKeyId: process.env.OUTBOUND_EMAIL_AWS_ACCESS_KEY_ID,
      secretAccessKey: process.env.OUTBOUND_EMAIL_AWS_SECRET_ACCESS_KEY,
    },
  } )

  await client.send( new SendEmailCommand( {
    FromEmailAddress: process.env.OUTBOUND_EMAIL_FROM,
    Destination: {ToAddresses: [to]},
    Content: {
      Simple: {
        Subject: {Data: subject, Charset: 'UTF-8'},
        Body: {Text: {Data: text, Charset: 'UTF-8'}},
      },
    },
  } ) )
}
