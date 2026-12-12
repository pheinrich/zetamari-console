import Card from '@mui/material/Card'
import CardContent from '@mui/material/CardContent'
import LinearProgress from '@mui/material/LinearProgress'
import Skeleton from '@mui/material/Skeleton'

// Shown the moment a page is navigated to, while its data loads - the
// lists read thousands of rows, and without this a nav click seemed to
// do nothing until they arrived.
export default function Loading()
{
  return (
    <Card aria-busy='true' aria-label='Loading'>
      <LinearProgress />
      <CardContent className='flex flex-col gap-4'>
        <Skeleton variant='text' width={180} height={36} />
        <Skeleton variant='rounded' height={40} />
        {Array.from( {length: 8}, (_, i) => <Skeleton key={i} variant='text' height={32} />)}
      </CardContent>
    </Card>
  )
}
