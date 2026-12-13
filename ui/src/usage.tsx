import { ICONS, Icon, SEGMENTS, fmt, usd } from './kit';
import type { Ledger } from './types';

export function UsagePanel({ ledger }: { ledger: Ledger | null }) {
  const total = ledger?.total_cost_usd ?? 0;

  return (
    <section className="block">
      <div className="blockhead">
        <span className="blocktitle">
          <Icon d={ICONS.coins} size={13} />
          Usage &amp; cost
        </span>
        {ledger && ledger.total_turns > 0 && (
          <span className="chip">{fmt(ledger.total_turns)} turns</span>
        )}
      </div>

      {!ledger || ledger.total_turns === 0 ? (
        <p className="emptynote">No turns recorded for this project yet.</p>
      ) : (
        <>
          <div className="costhero">
            <div className="costlabel">estimated spend</div>
            <div className="costvalue">{usd(total)}</div>
            <div className="costsub">at published list prices</div>
          </div>

          <div className="tiles">
            <div className="tile">
              <span>input</span>
              <b>{fmt(ledger.total_input)}</b>
            </div>
            <div className="tile">
              <span>output</span>
              <b>{fmt(ledger.total_output)}</b>
            </div>
            <div className="tile">
              <span>cache read</span>
              <b>{fmt(ledger.total_cache_read)}</b>
            </div>
            <div className="tile">
              <span>cache write</span>
              <b>{fmt(ledger.total_cache_write)}</b>
            </div>
          </div>

          {total > 0 && (
            <div className="split">
              <div className="splitbar">
                {ledger.rows
                  .filter((r) => r.cost_usd > 0)
                  .map((r, i) => (
                    <span
                      key={i}
                      style={{
                        width: (r.cost_usd / total) * 100 + '%',
                        background: SEGMENTS[i % SEGMENTS.length],
                      }}
                      title={r.model + ' ' + usd(r.cost_usd)}
                    />
                  ))}
              </div>
              <div className="splitlegend">cost share by model</div>
            </div>
          )}

          {ledger.unpriced_turns > 0 && (
            <div className="warnnote">
              {ledger.unpriced_turns} turn(s) used a model with no verified price and are
              excluded from the total.
            </div>
          )}

          <div className="modelrows">
            {ledger.rows.map((r, i) => {
              const color = SEGMENTS[i % SEGMENTS.length];
              const pct = total > 0 && r.cost_usd > 0 ? (r.cost_usd / total) * 100 : 0;
              return (
                <div className="mrow" key={i}>
                  <div className="mrowtop">
                    <span className="swatch" style={{ background: color }} />
                    <span className="mmodel" title={r.model}>
                      {r.model}
                    </span>
                    <span className="mcost">{r.priced ? usd(r.cost_usd) : '—'}</span>
                  </div>
                  <div className="mbar">
                    <span style={{ width: pct + '%', background: color }} />
                  </div>
                  <div className="msub">
                    {r.agent} · {r.turns} turn{r.turns === 1 ? '' : 's'} · in{' '}
                    {fmt(r.input_tokens)} · out {fmt(r.output_tokens)}
                  </div>
                </div>
              );
            })}
          </div>

          <p className="footnote">
            Estimated at published list API prices. On a subscription you are not charged
            this — it is a notional figure for comparing runs.
          </p>
        </>
      )}
    </section>
  );
}
