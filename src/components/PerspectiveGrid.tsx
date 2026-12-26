import React from 'react'

export const PerspectiveGrid: React.FC = () => {
  return (
    <>
      <div className="ultron-vignette fixed inset-0 pointer-events-none z-0" aria-hidden="true" />
      <div className="ultron-grid-horizon" aria-hidden="true" />
      <div className="ultron-grid-stage" aria-hidden="true">
        <div className="ultron-grid-plane" />
      </div>
    </>
  )
}
