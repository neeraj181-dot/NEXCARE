import React,{useContext,useState} from 'react';
import {Panel,Table,Tag,Notice,SectionContext} from '../../components.jsx';
import {OverviewCard, OverviewLink} from '../OverviewCard.jsx';
import {dispensePrescription} from '../../prescriptions.js';

function Dispense({order,stock,profile}) {
  const [busy,setBusy]=useState(false);
  const [error,report]=useState('');
  async function submit(event) {
    event.preventDefault();
    if(busy) return;
    setBusy(true);
    report('');
    try {
      await dispensePrescription(order,profile);
    } catch {
      report('Unable to dispense. Check admission status, stock and order status.');
    } finally {setBusy(false);}
  }
  if (!stock || stock.quantity<order.quantity || stock.expiresAt<=Date.now())
    return <Tag tone="amber">{stock?.expiresAt<=Date.now()?'Expired':'Insufficient stock'}</Tag>;
  return <form onSubmit={submit}>
    <label><span><input type="checkbox" required style={{width:'auto'}}/> Verified {order.quantity} units · {stock.batch}</span></label>
    <button className="outline" disabled={busy}>{busy?'Saving…':'Dispense'}</button>
    {error && <Notice>{error}</Notice>}
  </form>;
}

export function Pharmacy({profile,orders,inventory}) {
  const section=useContext(SectionContext);
  const issued=orders.filter(o=>o.status==='Issued').sort((a,b)=>a.issuedAt.toMillis()-b.issuedAt.toMillis());
  const filled=orders.filter(o=>o.status==='Dispensed').sort((a,b)=>b.dispensedAt.toMillis()-a.dispensedAt.toMillis());
  if (section==='overview') {
    const now=Date.now();
    const blocked=issued.filter(o=>{
      const stock=inventory.find(s=>s.batch===o.batch);
      return !stock || stock.quantity<o.quantity || stock.expiresAt<=now;
    }).length;
    const latest=filled[0];
    return <>
      <OverviewCard title="Dispensing queue" sub={profile.name}
        metrics={[["Awaiting dispensing", issued.length], ["Orders with stock issues", blocked]]}
        message={!issued.length && 'No issued prescriptions are waiting.'}>
        <OverviewLink role="pharmacy" page="prescription-queue" primary>View prescription queue</OverviewLink>
      </OverviewCard>
      <div className="two">
        <OverviewCard title="Latest dispensing" metrics={[["Completed orders", filled.length]]}
          message={latest ? <>{latest.medicine} · {latest.dispensedAt.toDate().toLocaleString()}</> : 'No completed orders.'}>
          <OverviewLink role="pharmacy" page="prescription-queue" icon="history">View dispensing history</OverviewLink>
        </OverviewCard>
        <OverviewCard title="Inventory status" metrics={[
          ['Stock batches', inventory.length],
          ['Out of stock', inventory.filter(s=>s.quantity===0).length],
          ['Expired', inventory.filter(s=>s.expiresAt<=now).length],
        ]} message={!inventory.length && 'No stock batches recorded.'}>
          <OverviewLink role="pharmacy" page="inventory">View inventory</OverviewLink>
        </OverviewCard>
      </div>
    </>;
  }
  return <>
    <Panel title="Prescription queue" sub={profile.name+' · Issued fictional orders only'}>
      <Table headers={['Hospital ID','Issued by','Medicine','Instructions','Units','Action']} empty="No issued prescriptions waiting."
        rows={issued.map(o=>[o.patient,<>{o.issuer}<br/>{o.issuedAt.toDate().toLocaleString()}</>,o.medicine,o.instructions,o.quantity,
          <Dispense key={o.id} order={o} profile={profile} stock={inventory.find(s=>s.batch===o.batch)}/>])}/>
      <h3>Dispensing history</h3>
      <Table headers={['Hospital ID','Medicine','Batch','Units','Dispensed by','Time']} empty="No completed orders."
        rows={filled.map(o=>[o.patient,o.medicine,o.batch,o.quantity,o.pharmacist,o.dispensedAt.toDate().toLocaleString()])}/>
    </Panel>
    <Panel title="Inventory" sub="Fictional stock · Full orders only">
      <Table headers={['Medicine','Batch','Quantity','Expiry (UTC)']}
        rows={inventory.map(s=>[s.name,s.batch,s.quantity,new Date(s.expiresAt-1).toISOString().slice(0,10)])}/>
    </Panel>
  </>;
}
