import { useNavigate } from 'react-router-dom';
import { useApi, useApp } from '../state';
import { Card, ErrorBox, FlagBadge, Loading, PageHeader, Table, fmt, type Col } from '../components/ui';

export default function Campaigns() {
  const { data, error } = useApi<any[]>('campaigns');
  const { attribution } = useApp();
  const nav = useNavigate();
  if (error) return <ErrorBox error={error} />;
  if (!data) return <Loading what="campaigns" />;
  const hasAtt = data.some((c) => c.attendees > 0);
  const cols: Col<any>[] = [
    { key: 'campaign_id', label: 'ID' },
    { key: 'campaign_name', label: 'Campaign', render: (r) => <span className="font-medium">{r.campaign_name}</span> },
    { key: 'flag', label: 'Flag', info: 'flag', sortValue: (r) => ({ stop: 3, change: 2, scale: 1 } as any)[r.flag?.flag] ?? 0, render: (r) => <FlagBadge flag={r.flag?.flag ?? 'none'} /> },
    { key: 'owner_name', label: 'Owner' },
    { key: 'status', label: 'Status' },
    { key: 'spend_inr', label: 'Spend', info: 'spend', align: 'right', render: (r) => fmt.inr(r.spend_inr) },
    { key: 'budget_used', label: 'Budget used', info: 'budget_used', align: 'right', render: (r) => (r.budget_inr ? `${fmt.pct(r.budget_used, 0)} of ${fmt.inrL(r.budget_inr)}` : 'no budget') },
    { key: 'people', label: 'People', info: 'identified', align: 'right', render: (r) => fmt.int(r.people) },
    { key: 'regs', label: 'Regs', info: 'registered', align: 'right', render: (r) => fmt.int(r.regs) },
    { key: 'people_to_reg', label: 'People → reg', info: 'people_to_reg', align: 'right', render: (r) => fmt.pct(r.people_to_reg) },
    { key: 'confirmed', label: 'Confirmed', info: 'confirmed', align: 'right', render: (r) => fmt.int(r.confirmed) },
    { key: 'reg_to_confirmed', label: 'Reg → confirmed', info: 'reg_to_confirmed', align: 'right', render: (r) => fmt.pct(r.reg_to_confirmed) },
    ...(hasAtt ? [
      { key: 'attendees', label: 'Attendees', info: 'attendees', align: 'right', render: (r: any) => fmt.int(r.attendees) } as Col<any>,
      { key: 'show_rate', label: 'Show rate', info: 'show_rate', align: 'right', render: (r: any) => fmt.pct(r.show_rate) } as Col<any>,
    ] : [
      { key: 'projected_attendees', label: 'Projected attendees', info: 'projected_attendees', align: 'right', render: (r: any) => fmt.int(r.projected_attendees) } as Col<any>,
    ]),
    { key: 'cost_per_reg', label: '₹ / reg', info: 'cost_per_reg', align: 'right', render: (r) => fmt.inr(r.cost_per_reg) },
    { key: hasAtt ? 'cost_per_attendee' : 'cost_per_projected_attendee_to_date', label: hasAtt ? '₹ / attendee' : '₹ / projected attendee', info: 'cost_per_attendee', align: 'right',
      render: (r) => fmt.inr(hasAtt ? r.cost_per_attendee : r.cost_per_projected_attendee_to_date) },
    { key: 'opt_out_rate', label: 'Opt-out', info: 'opt_out_rate', align: 'right', render: (r) => fmt.pct(r.opt_out_rate) },
    { key: 'planned_start_at', label: 'Planned dates', render: (r) => `${fmt.date(r.planned_start_at)} to ${fmt.date(r.planned_end_at)}` },
  ];
  const tot = data.reduce((a, c) => ({ spend: a.spend + c.spend_inr, regs: a.regs + c.regs, att: a.att + c.attendees, people: a.people + c.people }), { spend: 0, regs: 0, att: 0, people: 0 });
  return (
    <div className="space-y-4">
      <PageHeader title="Campaigns">
        <span className="text-xs text-muted">People = first touch. Regs and attendees = {attribution === 'first_touch' ? 'first touch' : 'registration campaign'}. Click a row for details.</span>
      </PageHeader>
      <Card>
        <div className="pt-3">
          <Table rows={data} cols={cols} rowKey={(r) => r.campaign_id} onRowClick={(r) => nav(`/campaigns/${r.campaign_id}`)} initialSort={{ key: 'campaign_id', dir: 1 }} />
        </div>
        <div className="text-xs text-muted mt-3 flex flex-wrap gap-x-5">
          <span>Total spend <b className="text-ink num">{fmt.inr(tot.spend)}</b></span>
          <span>People <b className="text-ink num">{fmt.int(tot.people)}</b></span>
          <span>Regs <b className="text-ink num">{fmt.int(tot.regs)}</b></span>
          {hasAtt && <span>Attendees with a campaign <b className="text-ink num">{fmt.int(tot.att)}</b> (walk-ins are unattributed)</span>}
          {hasAtt && <span>₹ / attendee <b className="text-ink num">{fmt.inr(tot.spend / tot.att)}</b></span>}
        </div>
      </Card>
    </div>
  );
}
