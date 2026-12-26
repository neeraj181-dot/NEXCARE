import React from 'react';
import {Panel} from '../components.jsx';

export {OverviewLink} from './OverviewAction.jsx';

export function OverviewCard({title, sub, metrics = [], message, children}) {
  return <Panel title={title} sub={sub}>
    {metrics.length > 0 && <div className="status-strip">
      {metrics.map(([label, value]) => <span key={label}>{label} <b>{value}</b></span>)}
    </div>}
    {message && <p className="empty">{message}</p>}
    {children}
  </Panel>;
}
