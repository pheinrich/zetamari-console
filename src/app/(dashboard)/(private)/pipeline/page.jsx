import { readPipelineOrders } from '@/db/actions/order'
import { readPiecesForProduction } from '@/db/actions/piece'
import Pipeline from './Pipeline'

// Everything ordered and not yet shipped - see Pipeline.jsx
export default async function PipelinePage()
{
  const [{orders, products}, pieces] = await Promise.all( [readPipelineOrders(), readPiecesForProduction()] )

  return <Pipeline orders={orders} products={products} pieces={pieces} />
}
