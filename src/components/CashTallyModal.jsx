// src/components/CashTallyModal.jsx
// Physical Cash Drawer (Galla / Cash Counter) Denomination Calculator & Day-End Closing

import { useState, useMemo } from 'react';
import { X, Calculator, CheckCircle2, AlertTriangle, ArrowRight } from 'lucide-react';
import { formatCurrency, localToday } from '../utils';

const DENOMINATIONS = [
  { value: 500, label: '₹500 Notes' },
  { value: 200, label: '₹200 Notes' },
  { value: 100, label: '₹100 Notes' },
  { value: 50,  label: '₹50 Notes' },
  { value: 20,  label: '₹20 Notes' },
  { value: 10,  label: '₹10 Notes' },
];

export default function CashTallyModal({ isOpen, onClose, systemCashInHand = 0, onSaveTally }) {
  const [counts, setCounts] = useState({
    500: '',
    200: '',
    100: '',
    50: '',
    20: '',
    10: '',
  });
  const [coins, setCoins] = useState('');
  const [notes, setNotes] = useState('');

  const totalCounted = useMemo(() => {
    let sum = 0;
    for (const d of DENOMINATIONS) {
      const count = Number(counts[d.value]) || 0;
      sum += count * d.value;
    }
    sum += Number(coins) || 0;
    return sum;
  }, [counts, coins]);

  const difference = totalCounted - systemCashInHand;
  const isMatch = Math.abs(difference) < 0.01;
  const isShortage = difference < -0.01;

  if (!isOpen) return null;

  const handleCountChange = (val, count) => {
    setCounts((prev) => ({
      ...prev,
      [val]: count.replace(/\D/g, ''),
    }));
  };

  const handleReset = () => {
    setCounts({ 500: '', 200: '', 100: '', 50: '', 20: '', 10: '' });
    setCoins('');
    setNotes('');
  };

  const handleSave = () => {
    const summary = {
      date: localToday(),
      counted: totalCounted,
      system: systemCashInHand,
      difference,
      counts,
      coins: Number(coins) || 0,
      note: notes,
    };
    if (onSaveTally) onSaveTally(summary);
    onClose();
  };

  return (
    <div
      className="modal-overlay"
      style={{
        zIndex: 99999,
        padding: '1rem',
      }}
      onClick={onClose}
    >
      <div
        className="modal-content"
        style={{
          width: '100%',
          maxWidth: 580,
          display: 'flex',
          flexDirection: 'column',
          padding: 0,
          overflow: 'hidden',
        }}
        onClick={(e) => e.stopPropagation()}
      >
        {/* Modal Header */}
        <div
          style={{
            padding: '1.25rem 1.5rem',
            borderBottom: '1px solid var(--line, rgba(20,20,19,0.1))',
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'space-between',
            background: 'var(--surface-2, #faf9f5)',
          }}
        >
          <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
            <div
              style={{
                width: 36,
                height: 36,
                borderRadius: 10,
                background: 'rgba(var(--primary-rgb), 0.12)',
                color: 'var(--primary, #c96442)',
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'center',
              }}
            >
              <Calculator size={20} strokeWidth={2} />
            </div>
            <div>
              <h3 style={{ margin: 0, fontSize: '1.05rem', fontWeight: 700, color: 'var(--ink, #141413)' }}>
                Daily Cash Drawer (Galla Tally)
              </h3>
              <p style={{ margin: 0, fontSize: '0.8rem', color: 'var(--ink-2, #78716c)' }}>
                Reconcile physical cash counted in drawer against system cash balance
              </p>
            </div>
          </div>
          <button
            type="button"
            className="icon-btn"
            onClick={onClose}
            aria-label="Close"
            style={{ border: 'none', background: 'transparent', cursor: 'pointer', color: 'var(--ink-2, #78716c)' }}
          >
            <X size={20} />
          </button>
        </div>

        {/* Modal Body */}
        <div style={{ padding: '1.5rem', overflowY: 'auto', maxHeight: '75vh' }}>
          {/* Summary Status Strip */}
          <div
            style={{
              display: 'grid',
              gridTemplateColumns: '1fr 1fr 1fr',
              gap: 12,
              marginBottom: '1.25rem',
              padding: '1rem',
              background: 'var(--surface-2, #faf9f5)',
              border: '1px solid var(--line, rgba(20,20,19,0.08))',
              borderRadius: 12,
            }}
          >
            <div>
              <div style={{ fontSize: '0.72rem', fontWeight: 600, color: 'var(--ink-2, #78716c)', textTransform: 'uppercase', letterSpacing: '0.04em' }}>
                Physical Counted
              </div>
              <div style={{ fontSize: '1.2rem', fontWeight: 700, color: 'var(--ink, #141413)', marginTop: 2 }}>
                {formatCurrency(totalCounted)}
              </div>
            </div>
            <div>
              <div style={{ fontSize: '0.72rem', fontWeight: 600, color: 'var(--ink-2, #78716c)', textTransform: 'uppercase', letterSpacing: '0.04em' }}>
                System Cash in Hand
              </div>
              <div style={{ fontSize: '1.2rem', fontWeight: 700, color: 'var(--ink, #141413)', marginTop: 2 }}>
                {formatCurrency(systemCashInHand)}
              </div>
            </div>
            <div>
              <div style={{ fontSize: '0.72rem', fontWeight: 600, color: 'var(--ink-2, #78716c)', textTransform: 'uppercase', letterSpacing: '0.04em' }}>
                Difference
              </div>
              <div
                style={{
                  fontSize: '1.2rem',
                  fontWeight: 700,
                  marginTop: 2,
                  color: isMatch ? '#10b981' : isShortage ? '#ef4444' : '#f59e0b',
                  display: 'flex',
                  alignItems: 'center',
                  gap: 4,
                }}
              >
                {isMatch ? (
                  <>
                    <CheckCircle2 size={16} /> Exact Match
                  </>
                ) : (
                  <>
                    <AlertTriangle size={16} />
                    {isShortage ? `-${formatCurrency(Math.abs(difference))}` : `+${formatCurrency(difference)}`}
                  </>
                )}
              </div>
            </div>
          </div>

          {/* Denominations Grid */}
          <div style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
            {DENOMINATIONS.map((d) => {
              const count = Number(counts[d.value]) || 0;
              const subtotal = count * d.value;
              return (
                <div
                  key={d.value}
                  style={{
                    display: 'flex',
                    alignItems: 'center',
                    justifyContent: 'space-between',
                    padding: '0.55rem 0.85rem',
                    borderRadius: 10,
                    border: '1px solid var(--line, rgba(20,20,19,0.08))',
                    background: 'var(--surface, #ffffff)',
                  }}
                >
                  <div style={{ width: 140, fontWeight: 600, fontSize: '0.88rem', color: 'var(--ink, #141413)' }}>
                    {d.label}
                  </div>
                  <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
                    <span style={{ fontSize: '0.85rem', color: 'var(--ink-2, #78716c)' }}>×</span>
                    <input
                      type="text"
                      inputMode="numeric"
                      placeholder="0"
                      value={counts[d.value]}
                      onChange={(e) => handleCountChange(d.value, e.target.value)}
                      style={{
                        width: 80,
                        padding: '0.4rem 0.6rem',
                        fontSize: '0.92rem',
                        textAlign: 'right',
                        border: '1px solid var(--line, rgba(20,20,19,0.15))',
                        borderRadius: 8,
                        background: 'var(--surface-2, #faf9f5)',
                        color: 'var(--ink, #141413)',
                        fontWeight: 600,
                      }}
                    />
                  </div>
                  <div
                    style={{
                      width: 120,
                      textAlign: 'right',
                      fontWeight: 700,
                      fontSize: '0.92rem',
                      color: subtotal > 0 ? 'var(--ink, #141413)' : 'var(--ink-2, #a8a29e)',
                    }}
                  >
                    = {formatCurrency(subtotal)}
                  </div>
                </div>
              );
            })}

            {/* Coins row */}
            <div
              style={{
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'space-between',
                padding: '0.55rem 0.85rem',
                borderRadius: 10,
                border: '1px solid var(--line, rgba(20,20,19,0.08))',
                background: 'var(--surface, #ffffff)',
              }}
            >
              <div style={{ width: 140, fontWeight: 600, fontSize: '0.88rem', color: 'var(--ink, #141413)' }}>
                Loose Coins Total
              </div>
              <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
                <span style={{ fontSize: '0.85rem', color: 'var(--ink-2, #78716c)' }}>₹</span>
                <input
                  type="text"
                  inputMode="numeric"
                  placeholder="0"
                  value={coins}
                  onChange={(e) => setCoins(e.target.value.replace(/\D/g, ''))}
                  style={{
                    width: 80,
                    padding: '0.4rem 0.6rem',
                    fontSize: '0.92rem',
                    textAlign: 'right',
                    border: '1px solid var(--line, rgba(20,20,19,0.15))',
                    borderRadius: 8,
                    background: 'var(--surface-2, #faf9f5)',
                    color: 'var(--ink, #141413)',
                    fontWeight: 600,
                  }}
                />
              </div>
              <div
                style={{
                  width: 120,
                  textAlign: 'right',
                  fontWeight: 700,
                  fontSize: '0.92rem',
                  color: Number(coins) > 0 ? 'var(--ink, #141413)' : 'var(--ink-2, #a8a29e)',
                }}
              >
                = {formatCurrency(Number(coins) || 0)}
              </div>
            </div>
          </div>

          {/* Remarks / Closing Note */}
          <div style={{ marginTop: '1.25rem' }}>
            <label style={{ display: 'block', fontSize: '0.8rem', fontWeight: 600, color: 'var(--ink, #141413)', marginBottom: 6 }}>
              Closing Remarks / Cashier Note
            </label>
            <input
              type="text"
              placeholder="e.g. End of day tally by cashier Rahul — exact match"
              value={notes}
              onChange={(e) => setNotes(e.target.value)}
              style={{
                width: '100%',
                padding: '0.55rem 0.85rem',
                border: '1px solid var(--line, rgba(20,20,19,0.15))',
                borderRadius: 8,
                background: 'var(--surface-2, #faf9f5)',
                color: 'var(--ink, #141413)',
                fontSize: '0.86rem',
              }}
            />
          </div>
        </div>

        {/* Modal Footer */}
        <div
          style={{
            padding: '1rem 1.5rem',
            borderTop: '1px solid var(--line, rgba(20,20,19,0.1))',
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'space-between',
            background: 'var(--surface-2, #faf9f5)',
          }}
        >
          <button
            type="button"
            className="btn btn-secondary"
            onClick={handleReset}
            style={{ fontSize: '0.85rem' }}
          >
            Clear Counts
          </button>
          <div style={{ display: 'flex', gap: 10 }}>
            <button
              type="button"
              className="btn btn-secondary"
              onClick={onClose}
              style={{ fontSize: '0.85rem' }}
            >
              Cancel
            </button>
            <button
              type="button"
              className="btn btn-primary"
              onClick={handleSave}
              style={{
                fontSize: '0.85rem',
                background: 'var(--primary, #c96442)',
                color: '#fff',
                border: 'none',
                display: 'flex',
                alignItems: 'center',
                gap: 6,
              }}
            >
              Record Closing Tally <ArrowRight size={15} />
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}
