import React from 'react';
import {Panel} from '../components.jsx';

export {OverviewLink} from './OverviewAction.jsx';

export function OverviewCard({title, sub, metrics = [], message, children}) {
  return <Panel title={title} sub={sub}>
    {metrics.length > 0 && <dl className="nc-metrics" aria-label={title+" summary"}>
      {metrics.map(([label, value]) => <div key={label}><dt>{label}</dt><dd>{value}</dd></div>)}
    </dl>}
    {message && <p className="empty">{message}</p>}
    {children}
  </Panel>;
}
