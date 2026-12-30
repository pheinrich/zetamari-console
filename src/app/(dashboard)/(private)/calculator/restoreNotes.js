import { encodeEntry } from './urlCodec'

// Pieces' notes aren't in the URL with the rest of them (see urlCodec.js):
// they'd make it too long to load. After a reload they come from this tab's
// `snapshot` of the same pieces, or else from the Proposal being edited
// (`saved`, its entries). An entry that says what its notes are, even null,
// keeps them.
export function restoreNotes( {current, gallery}, snapshot, saved = [] )
{
  const same = (a, b) => Boolean( a && b ) && encodeEntry( a ) === encodeEntry( b )

  const restore = (entry, kept, index) => {
    if( entry.notes !== undefined )
      return entry

    const from = same( entry, kept ) ? kept : same( entry, saved[index] ) ? saved[index] : saved.find( s => same( entry, s ) )

    return {...entry, notes: from?.notes ?? null}
  }

  return {
    current: restore( current, snapshot?.current, 0 ),
    gallery: gallery.map( (entry, i) => restore( entry, snapshot?.gallery?.[i], i ) ),
  }
}
