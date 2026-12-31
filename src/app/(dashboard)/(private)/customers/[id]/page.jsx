import Link from 'next/link'
import { notFound } from 'next/navigation'

import Grid from '@mui/material/Grid2'
import Card from '@mui/material/Card'
import CardHeader from '@mui/material/CardHeader'
import CardContent from '@mui/material/CardContent'
import Chip from '@mui/material/Chip'
import Typography from '@mui/material/Typography'

import { readCustomer, readCustomerOrders } from '@/db/actions/person'
import { readEvents } from '@/db/actions/event'
import { readPersonImages } from '@/db/actions/personImage'
import { isApronEligible, isDiscountEligible } from '@/libs/customerLoyalty'
import CustomerImages from './CustomerImages'
import CustomerOrdersTable from './CustomerOrdersTable'
import CustomerProfile from './CustomerProfile'
import CustomerSourceEditor from './CustomerSourceEditor'
import CustomerTabs from './CustomerTabs'
import CustomerTestimonial from './CustomerTestimonial'

// Cutting a thumbnail out of a big photo (a server action of this page)
export const maxDuration = 30

export default async function CustomerPage( {params} )
{
  const {id} = await params

  const [customer, orders, events, images] = await Promise.all([
    readCustomer( id, true ),
    readCustomerOrders( id ),
    readEvents(),
    readPersonImages( id ),
  ])

  if( !customer )
    return notFound()

  // Only enrolled/completed seats count toward the apron/discount
  // thresholds - same definition countCustomerClasses() in
  // db/actions/customer.js uses server-side, applied here to the eager-
  // loaded roster instead of a second query.
  const attendances = customer.LiveClassAttendees || []
  const classCount = attendances.filter( a => ['enrolled', 'completed'].includes( a.status ) ).length

  return (
    <Grid container spacing={6}>
      <Grid size={{ xs: 12, md: 5, lg: 4 }}>
        <CustomerProfile customer={customer} orderCount={orders.length} classCount={classCount} />
      </Grid>
      <Grid size={{ xs: 12, md: 7, lg: 8 }}>
        <CustomerTabs
          tabContent={{
            orders: <CustomerOrdersTable orders={orders} />,
            classes: (
              <Card>
                <CardHeader
                  title='Classes'
                  subheader={classCount > 0 ? (
                    <div className='flex flex-wrap items-center gap-2 mt-1'>
                      {isApronEligible( classCount ) && <Chip label='Apron eligible' color='success' variant='tonal' size='small' />}
                      {isDiscountEligible( classCount ) && <Chip label='Discount eligible' color='success' variant='tonal' size='small' />}
                    </div>
                  ) : undefined}
                />
                <CardContent>
                  {0 === attendances.length ? (
                    <Typography color='text.secondary'>Hasn&apos;t attended any live classes yet.</Typography>
                  ) : (
                    <div className='flex flex-col gap-3'>
                      {attendances.map( attendance => (
                        <div key={attendance.id} className='flex flex-wrap items-center justify-between gap-2'>
                          <div className='flex flex-col'>
                            <Link href={`/live-classes/${attendance.LiveClass?.id}`}>{attendance.LiveClass?.name}</Link>
                            <Typography variant='caption' color='text.secondary'>{attendance.LiveClass?.startDate}</Typography>
                          </div>
                          <Chip label={attendance.status} variant='tonal' size='small' />
                        </div>
                      ) )}
                    </div>
                  )}
                </CardContent>
              </Card>
            ),
            images: <CustomerImages customerId={customer.id} images={images} hasThumbnail={Boolean( customer.thumbnailUrl )} />,
            testimonial: <CustomerTestimonial customerId={customer.id} testimonial={customer.testimonial} />,
            sources: (
              <Card>
                <CardHeader title='Sources' subheader='Everywhere this customer/contact record has come from' />
                <CardContent>
                  <CustomerSourceEditor customerId={customer.id} sources={customer.CustomerSources || []} eventOptions={events} />
                </CardContent>
              </Card>
            ),
          }}
        />
      </Grid>
    </Grid>
  )
}
