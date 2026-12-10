import Box from '@mui/material/Box';
import { formatMinutesOfDay, toZoned, type LocalDate } from '@/shared';
import { useRef, useState, type PointerEvent as ReactPointerEvent, type ReactNode } from 'react';
import type { Booking, BookingStatus } from '../../api';

/** One column of the grid: a staff member on a date. */
export type Column = { key: string; date: LocalDate; staffId: string; label: ReactNode };

/** Where a booking was dropped or an empty slot was clicked: local minutes since midnight. */
export type Target = { date: LocalDate; staffId: string; minutes: number };

type Props = {
  columns: Column[];
  timezone: string;
  /** Local minutes the grid shows, multiples of 60. */
  fromMinute: number;
  toMinute: number;
  bookings: Booking[];
  /** Working spans per staff member (UTC). Outside them the grid is shaded. */
  working: Map<string, { start: string; end: string }[]>;
  editable: boolean;
  onMove: (booking: Booking, target: Target) => void;
  onOpen: (booking: Booking) => void;
  onCreate: (target: Target) => void;
};

const PX_PER_MIN = 1;
const SNAP = 15;
/** Pointer travel (px) below which a press on a booking is a click, not a drag. */
const CLICK_SLOP = 4;

export const STATUS_STYLE: Record<BookingStatus, { bg: string; border: string; text: string }> = {
  awaiting_payment: { bg: '#F3ECF7', border: '#7D5A94', text: '#3F2A4D' },
  pending: { bg: '#FFF6E0', border: '#C98A1B', text: '#5C4100' },
  confirmed: { bg: '#D3E4EF', border: '#2F4A63', text: '#1E2833' },
  completed: { bg: '#E3EFE3', border: '#4E7A55', text: '#24402A' },
  no_show: { bg: '#F6E1E1', border: '#A04848', text: '#5A1F1F' },
  cancelled: { bg: '#EEF0F2', border: '#9AA5B1', text: '#5E6873' },
};
const MOVABLE: readonly BookingStatus[] = ['pending', 'confirmed'];

/** The part of [start, end) that falls on a local date, in local minutes; null when none. */
export function clip(start: string, end: string, date: LocalDate, timezone: string): { from: number; to: number } | null {
  const s = toZoned(new Date(start), timezone);
  const e = toZoned(new Date(end), timezone);
  const from = s.date === date ? s.minutes : s.date < date ? 0 : null;
  const to = e.date === date ? e.minutes : e.date > date ? 1440 : null;
  return from === null || to === null || to <= from ? null : { from, to };
}

type Drag = { booking: Booking; x: number; y: number; delta: number; column: number; moved: boolean };

/** Time grid with one column per staff member and date; bookings can be dragged to another time or column. */
export default function CalendarGrid({ columns, timezone, fromMinute, toMinute, bookings, working, editable, onMove, onOpen, onCreate }: Props) {
  const columnRefs = useRef<(HTMLDivElement | null)[]>([]);
  const [drag, setDrag] = useState<Drag | null>(null);
  const height = (toMinute - fromMinute) * PX_PER_MIN;
  const now = toZoned(new Date(), timezone);

  const columnAt = (clientX: number) => columnRefs.current.findIndex((el) => el && clientX >= el.getBoundingClientRect().left && clientX < el.getBoundingClientRect().right);

  function startDrag(e: ReactPointerEvent, booking: Booking, column: number) {
    e.stopPropagation();
    if (e.button !== 0) return;
    (e.currentTarget as HTMLElement).setPointerCapture(e.pointerId);
    setDrag({ booking, x: e.clientX, y: e.clientY, delta: 0, column, moved: false });
  }

  function moveDrag(e: ReactPointerEvent) {
    if (!drag) return;
    const moved = drag.moved || Math.abs(e.clientX - drag.x) > CLICK_SLOP || Math.abs(e.clientY - drag.y) > CLICK_SLOP;
    if (!moved || !editable || !MOVABLE.includes(drag.booking.status)) {
      if (moved !== drag.moved) setDrag({ ...drag, moved });
      return;
    }
    const column = columnAt(e.clientX);
    setDrag({ ...drag, moved, delta: Math.round((e.clientY - drag.y) / PX_PER_MIN / SNAP) * SNAP, column: column === -1 ? drag.column : column });
  }

  function endDrag(columnIndex: number) {
    if (!drag) return;
    setDrag(null);
    if (!drag.moved) return onOpen(drag.booking);
    const target = droppedAt(drag, columnIndex);
    if (target) onMove(drag.booking, target);
  }

  /** Where the dragged booking would land, or null when it has not moved. */
  function droppedAt(d: Drag, fromColumn: number): Target | null {
    const span = clip(d.booking.start, d.booking.end, columns[fromColumn]!.date, timezone);
    if (!span) return null;
    const duration = span.to - span.from;
    const minutes = Math.min(Math.max(span.from + d.delta, 0), 1440 - duration);
    const column = columns[d.column]!;
    if (minutes === span.from && d.column === fromColumn) return null;
    return { date: column.date, staffId: column.staffId, minutes };
  }

  function create(e: ReactPointerEvent<HTMLDivElement>, column: Column) {
    if (!editable || e.button !== 0) return;
    const offset = e.clientY - e.currentTarget.getBoundingClientRect().top;
    const minutes = fromMinute + Math.floor(offset / PX_PER_MIN / SNAP) * SNAP;
    onCreate({ date: column.date, staffId: column.staffId, minutes });
  }

  const hours = Array.from({ length: (toMinute - fromMinute) / 60 }, (_, i) => fromMinute + i * 60);

  return (
    <Box sx={{ overflowX: 'auto', border: 1, borderColor: 'sky.line', bgcolor: 'sky.paper' }}>
      <Box sx={{ display: 'grid', gridTemplateColumns: `56px repeat(${columns.length}, minmax(132px, 1fr))`, minWidth: 56 + columns.length * 132 }}>
        {/* Header row */}
        <Box sx={{ borderBottom: 1, borderColor: 'sky.line', position: 'sticky', left: 0, bgcolor: 'sky.paper', zIndex: 3 }} />
        {columns.map((c) => (
          <Box key={c.key} sx={{ p: 1, borderBottom: 1, borderLeft: 1, borderColor: 'sky.line', fontSize: 14, textAlign: 'center', letterSpacing: '.08em' }}>
            {c.label}
          </Box>
        ))}

        {/* Time axis */}
        <Box sx={{ position: 'sticky', left: 0, zIndex: 2, bgcolor: 'sky.paper', height }}>
          {hours.map((m) => (
            <Box key={m} sx={{ position: 'absolute', top: (m - fromMinute) * PX_PER_MIN - 7, right: 8, fontSize: 12, color: 'sky.muted' }}>
              {m > fromMinute && formatMinutesOfDay(m)}
            </Box>
          ))}
        </Box>

        {columns.map((column, index) => {
          const spans = (working.get(column.staffId) ?? []).map((w) => clip(w.start, w.end, column.date, timezone)).filter((w) => w !== null);
          const inColumn = bookings.filter((b) => b.staffId === column.staffId && clip(b.start, b.end, column.date, timezone));
          return (
            <Box
              key={column.key}
              ref={(el: HTMLDivElement | null) => {
                columnRefs.current[index] = el;
              }}
              onPointerDown={(e) => create(e, column)}
              sx={{
                position: 'relative',
                height,
                borderLeft: 1,
                borderColor: 'sky.line',
                // Not working: shaded. Hour lines on top.
                bgcolor: '#E6ECF1',
                cursor: editable ? 'cell' : 'default',
                touchAction: 'pan-x pan-y',
              }}
            >
              {spans.map((w, i) => (
                <Box key={i} sx={{ position: 'absolute', left: 0, right: 0, top: (Math.max(w.from, fromMinute) - fromMinute) * PX_PER_MIN, height: (Math.min(w.to, toMinute) - Math.max(w.from, fromMinute)) * PX_PER_MIN, bgcolor: 'sky.paper' }} />
              ))}
              {hours.map((m) => (
                <Box key={m} sx={{ position: 'absolute', left: 0, right: 0, top: (m - fromMinute) * PX_PER_MIN, borderTop: '1px solid', borderColor: m === fromMinute ? 'transparent' : 'sky.line', opacity: 0.6, pointerEvents: 'none' }} />
              ))}
              {column.date === now.date && now.minutes >= fromMinute && now.minutes < toMinute && (
                <Box sx={{ position: 'absolute', left: 0, right: 0, top: (now.minutes - fromMinute) * PX_PER_MIN, borderTop: '2px solid #C0392B', zIndex: 2, pointerEvents: 'none' }} />
              )}

              {inColumn.map((b) => {
                const span = clip(b.start, b.end, column.date, timezone)!;
                const blocked = clip(b.blockedStart, b.blockedEnd, column.date, timezone) ?? span;
                const dragging = drag?.booking.id === b.id && drag.moved;
                const style = STATUS_STYLE[b.status];
                const top = (span.from - fromMinute) * PX_PER_MIN;
                return (
                  <Box
                    key={b.id}
                    role="button"
                    tabIndex={0}
                    aria-label={`${b.startLocal.slice(11)} ${b.customer.name} ${b.serviceName}`}
                    onKeyDown={(e) => (e.key === 'Enter' || e.key === ' ') && onOpen(b)}
                    onPointerDown={(e) => startDrag(e, b, index)}
                    onPointerMove={moveDrag}
                    onPointerUp={() => endDrag(index)}
                    onPointerCancel={() => setDrag(null)}
                    sx={{ position: 'absolute', left: 4, right: 4, top, height: (span.to - span.from) * PX_PER_MIN, opacity: dragging ? 0.35 : 1, zIndex: 1 }}
                  >
                    {/* Buffers: the blocked time around the service. */}
                    <Box
                      sx={{
                        position: 'absolute',
                        inset: 0,
                        top: (blocked.from - span.from) * PX_PER_MIN,
                        bottom: (span.to - blocked.to) * PX_PER_MIN,
                        bgcolor: style.border,
                        opacity: 0.12,
                        borderRadius: 1,
                        pointerEvents: 'none',
                      }}
                    />
                    <Block booking={b} style={style} />
                  </Box>
                );
              })}

              {drag?.moved && drag.column === index && editable && MOVABLE.includes(drag.booking.status) && (
                <Ghost drag={drag} columns={columns} timezone={timezone} fromMinute={fromMinute} droppedAt={droppedAt} />
              )}
            </Box>
          );
        })}
      </Box>
    </Box>
  );
}

function Block({ booking: b, style }: { booking: Booking; style: (typeof STATUS_STYLE)[BookingStatus] }) {
  return (
    <Box
      sx={{
        position: 'relative',
        height: '100%',
        overflow: 'hidden',
        bgcolor: style.bg,
        color: style.text,
        borderLeft: '3px solid',
        borderLeftColor: style.border,
        borderLeftStyle: b.status === 'pending' ? 'dashed' : 'solid',
        borderRadius: 1,
        px: 0.75,
        py: 0.25,
        fontSize: 12,
        lineHeight: 1.35,
        cursor: 'pointer',
        textDecoration: b.status === 'cancelled' ? 'line-through' : 'none',
        userSelect: 'none',
      }}
    >
      <Box component="strong" sx={{ fontWeight: 600 }}>
        {b.startLocal.slice(11)}–{b.endLocal.slice(11)}
      </Box>{' '}
      {b.customer.name}
      <Box sx={{ opacity: 0.8 }}>{b.serviceName}</Box>
    </Box>
  );
}

/** Where the dragged booking will land, drawn in the column under the pointer. */
function Ghost({ drag, columns, timezone, fromMinute, droppedAt }: { drag: Drag; columns: Column[]; timezone: string; fromMinute: number; droppedAt: (d: Drag, from: number) => Target | null }) {
  const from = columns.findIndex((c) => c.staffId === drag.booking.staffId && clip(drag.booking.start, drag.booking.end, c.date, timezone));
  if (from === -1) return null;
  const span = clip(drag.booking.start, drag.booking.end, columns[from]!.date, timezone)!;
  const target = droppedAt(drag, from) ?? { minutes: span.from };
  return (
    <Box
      sx={{
        position: 'absolute',
        left: 4,
        right: 4,
        top: (target.minutes - fromMinute) * PX_PER_MIN,
        height: (span.to - span.from) * PX_PER_MIN,
        border: '2px dashed',
        borderColor: 'sky.accent',
        borderRadius: 1,
        bgcolor: 'rgba(47,74,99,0.08)',
        fontSize: 12,
        px: 0.75,
        zIndex: 3,
        pointerEvents: 'none',
      }}
    >
      {formatMinutesOfDay(target.minutes)}
    </Box>
  );
}
