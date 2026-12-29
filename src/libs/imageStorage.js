import { S3Client } from '@aws-sdk/client-s3'

// The S3 bucket the console's images are in, and its client. Its IAM user's
// keys are PRODUCT_IMAGES_AWS_*, not the AWS_* names Vercel reserves.
export const BUCKET = process.env.PRODUCT_IMAGES_S3_BUCKET || 'zetamari-console'

export const canStoreImages = () => Boolean( process.env.PRODUCT_IMAGES_AWS_ACCESS_KEY_ID )

export function s3Client()
{
  return new S3Client( {
    region: process.env.PRODUCT_IMAGES_AWS_REGION || 'us-west-2',
    credentials: {
      accessKeyId: process.env.PRODUCT_IMAGES_AWS_ACCESS_KEY_ID,
      secretAccessKey: process.env.PRODUCT_IMAGES_AWS_SECRET_ACCESS_KEY,
    },
  } )
}
