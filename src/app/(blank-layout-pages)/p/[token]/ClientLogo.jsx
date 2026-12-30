import Logo from '@components/layout/shared/Logo'

// The logo on a client's pages, larger than in the console's open sidebar
export default function ClientLogo()
{
  return <div style={{inlineSize: 240, maxInlineSize: '100%'}}><Logo fill /></div>
}
