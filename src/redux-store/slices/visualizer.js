import { createSlice } from '@reduxjs/toolkit'

// The Visualizer's working panel, lightbox and view settings, kept for this
// browser tab (by redux-persist, in sessionStorage - see redux-store/
// index.js), so they're still there after a reload or a visit to another
// page. It's the only place they're kept until they're saved as a Proposal.
// The printed reports read them from here too.
//
// Shape: {current, gallery, selectedIndex, proposalId, pinned, tabVisible,
// pricingColumnVisible}. `current` and each `gallery` entry are {outsideId,
// insideId, rabbetId, width, height, border, label, settings, preset,
// include, pricingOverrides, weightOverrides, notes}. `selectedIndex` is the
// lightbox entry the working panel is showing, and `proposalId` the Proposal
// being edited; either may be null.
const initialState = {
  snapshot: null,
}

export const visualizerSlice = createSlice({
  name: 'visualizer',
  initialState,
  reducers: {
    setVisualizerSnapshot: (state, action) => {
      state.snapshot = action.payload
    },
  },
})

export const { setVisualizerSnapshot } = visualizerSlice.actions
export default visualizerSlice.reducer
