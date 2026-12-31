'use client'

import { useState } from 'react'

import Grid from '@mui/material/Grid2'
import Tab from '@mui/material/Tab'
import TabContext from '@mui/lab/TabContext'
import TabPanel from '@mui/lab/TabPanel'

import CustomTabList from '@core/components/mui/TabList'

const TABS = [
  { value: 'orders', label: 'Orders', icon: 'ri-shopping-cart-2-line' },
  { value: 'classes', label: 'Classes', icon: 'ri-graduation-cap-line' },
  { value: 'images', label: 'Images', icon: 'ri-image-line' },
  { value: 'testimonial', label: 'Testimonial', icon: 'ri-double-quotes-l', keepMounted: true },   // keeps unsaved text
  { value: 'sources', label: 'Sources', icon: 'ri-links-line' },
]

// Right-hand pane of the customer page, like products/[id]/ProductTabs.
// `tabContent` maps each tab value to its (server-rendered) content.
export default function CustomerTabs( {tabContent} )
{
  const [activeTab, setActiveTab] = useState( 'orders' )

  return (
    <TabContext value={activeTab}>
      <Grid container spacing={6}>
        <Grid size={{ xs: 12 }}>
          <CustomTabList onChange={(e, value) => setActiveTab( value )} variant='scrollable' pill='true'>
            {TABS.map( tab => (
              <Tab
                key={tab.value}
                value={tab.value}
                label={tab.label}
                icon={<i className={tab.icon} />}
                iconPosition='start'
              />
            ) )}
          </CustomTabList>
        </Grid>
        <Grid size={{ xs: 12 }}>
          {TABS.map( tab => (
            <TabPanel key={tab.value} value={tab.value} keepMounted={tab.keepMounted} className='p-0'>
              {tabContent[tab.value]}
            </TabPanel>
          ) )}
        </Grid>
      </Grid>
    </TabContext>
  )
}
