import { useState, useRef, useEffect, useMemo } from 'react';
import { createPortal } from 'react-dom';
import { Calendar, ChevronLeft, ChevronRight, Clock } from 'lucide-react';

const WEEKDAYS = ['Su', 'Mo', 'Tu', 'We', 'Th', 'FR'.slice(0, 2), 'Sa'].map((d) =>
  d === 'FR' ? 'Fr' : d
);
const MONTHS = [
  'January', 'February', 'March', 'April', 'May', 'June',
  'July', 'August', 'September', 'October', 'November', 'December'
];
const MONTHS_SHORT = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];

const TIME_SLOTS = Array.from({ length: 48 }, (_, i) => {
  const hour24 = Math.floor(i / 2);
  const minute = i % 2 === 0 ? 0 : 30;
  const hh = String(hour24).padStart(2, '0');
  const mm = String(minute).padStart(2, '0');
  const period = hour24 >= 12 ? 'PM' : 'AM';
  const hour12 = hour24 % 12 === 0 ? 12 : hour24 % 12;
  return {
    value: `${hh}:${mm}`,
    label: `${hour12}:${mm} ${period}`
  };
});

const pad2 = (n) => String(n).padStart(2, '0');

const parseIsoLocal = (val) => {
  if (!val || typeof val !== 'string') return { datePart: '', timePart: '' };
  const [datePart = '', rawTime = ''] = val.split('T');
  const timePart = rawTime.slice(0, 5);
  return { datePart, timePart };
};

const formatDisplayValue = (val) => {
  const { datePart, timePart } = parseIsoLocal(val);
  if (!datePart) return '';
  const [yStr, mStr, dStr] = datePart.split('-');
  const year = Number(yStr);
  const monthIdx = Number(mStr) - 1;
  const day = Number(dStr);
  if (!year || monthIdx < 0 || monthIdx > 11 || !day) return val;

  let formatted = `${pad2(day)} ${MONTHS_SHORT[monthIdx]} ${year}`;
  if (timePart && /^\d{2}:\d{2}$/.test(timePart)) {
    const [hStr, minStr] = timePart.split(':');
    const h24 = Number(hStr);
    const period = h24 >= 12 ? 'PM' : 'AM';
    const h12 = h24 % 12 === 0 ? 12 : h24 % 12;
    formatted += ` · ${h12}:${minStr} ${period}`;
  }
  return formatted;
};

/**
 * Monochrome custom Date & Time picker rendered in a portal so it never clips inside scroll/overflow modals.
 */
export default function CustomDateTimePicker({
  value = '',
  onChange,
  placeholder = 'Select date & time...',
  disabled = false
}) {
  const [isOpen, setIsOpen] = useState(false);
  const triggerRef = useRef(null);
  const popoverRef = useRef(null);
  const timeListRef = useRef(null);
  const [coords, setCoords] = useState({ top: 0, left: 0, placeAbove: false });

  const today = useMemo(() => {
    const now = new Date();
    return new Date(now.getFullYear(), now.getMonth(), now.getDate());
  }, []);

  const { datePart, timePart } = useMemo(() => parseIsoLocal(value), [value]);

  const [viewYear, setViewYear] = useState(() => {
    if (datePart) {
      const y = Number(datePart.split('-')[0]);
      if (y) return y;
    }
    return today.getFullYear();
  });

  const [viewMonth, setViewMonth] = useState(() => {
    if (datePart) {
      const m = Number(datePart.split('-')[1]) - 1;
      if (!Number.isNaN(m) && m >= 0 && m <= 11) return m;
    }
    return today.getMonth();
  });

  const updatePopoverPosition = () => {
    const el = triggerRef.current;
    if (!el) return;
    const rect = el.getBoundingClientRect();
    const popW = Math.min(392, window.innerWidth - 24);
    const popH = 296;
    const spaceBelow = window.innerHeight - rect.bottom;
    const placeAbove = spaceBelow < popH + 12 && rect.top > popH + 12;
    const left = Math.max(12, Math.min(rect.left, window.innerWidth - popW - 12));
    const top = placeAbove ? rect.top - 6 : rect.bottom + 6;
    setCoords({ top, left, width: popW, placeAbove });
  };

  useEffect(() => {
    if (!isOpen) return;
    updatePopoverPosition();

    // Scroll time list cleanly toward selected time or 09:00 AM
    requestAnimationFrame(() => {
      if (timeListRef.current) {
        const target = timeListRef.current.querySelector('[data-selected="true"]')
          || timeListRef.current.querySelector('[data-time="09:00"]');
        if (target) {
          timeListRef.current.scrollTop = Math.max(0, target.offsetTop - 52);
        }
      }
    });

    const handleOutside = (e) => {
      if (
        triggerRef.current?.contains(e.target) ||
        popoverRef.current?.contains(e.target)
      ) {
        return;
      }
      setIsOpen(false);
    };

    const handleKey = (e) => {
      if (e.key === 'Escape') setIsOpen(false);
    };

    const handleReposition = () => updatePopoverPosition();

    document.addEventListener('mousedown', handleOutside);
    document.addEventListener('keydown', handleKey);
    window.addEventListener('resize', handleReposition);
    window.addEventListener('scroll', handleReposition, true);
    return () => {
      document.removeEventListener('mousedown', handleOutside);
      document.removeEventListener('keydown', handleKey);
      window.removeEventListener('resize', handleReposition);
      window.removeEventListener('scroll', handleReposition, true);
    };
  }, [isOpen]);

  const calendarCells = useMemo(() => {
    const firstWeekday = new Date(viewYear, viewMonth, 1).getDay();
    const daysInMonth = new Date(viewYear, viewMonth + 1, 0).getDate();
    const cells = [];
    for (let i = 0; i < firstWeekday; i++) {
      cells.push({ type: 'blank', key: `b-${i}` });
    }
    for (let day = 1; day <= daysInMonth; day++) {
      const cellDate = new Date(viewYear, viewMonth, day);
      const isoDate = `${viewYear}-${pad2(viewMonth + 1)}-${pad2(day)}`;
      cells.push({
        type: 'day',
        key: isoDate,
        day,
        isoDate,
        isToday: cellDate.getTime() === today.getTime(),
        isPast: cellDate.getTime() < today.getTime(),
        isSelected: datePart === isoDate
      });
    }
    return cells;
  }, [viewYear, viewMonth, datePart, today]);

  const handlePrevMonth = () => {
    if (viewMonth === 0) {
      setViewMonth(11);
      setViewYear((y) => y - 1);
    } else {
      setViewMonth((m) => m - 1);
    }
  };

  const handleNextMonth = () => {
    if (viewMonth === 11) {
      setViewMonth(0);
      setViewYear((y) => y + 1);
    } else {
      setViewMonth((m) => m + 1);
    }
  };

  const handleSelectDay = (isoDate) => {
    const nextTime = timePart || '10:00';
    onChange(`${isoDate}T${nextTime}`);
  };

  const handleSelectTime = (slotValue) => {
    const fallbackToday = `${today.getFullYear()}-${pad2(today.getMonth() + 1)}-${pad2(today.getDate())}`;
    const nextDate = datePart || fallbackToday;
    onChange(`${nextDate}T${slotValue}`);
  };

  const displayText = formatDisplayValue(value);

  return (
    <div className="lead-dtp-wrap">
      <button
        ref={triggerRef}
        type="button"
        disabled={disabled}
        className={`lead-dtp-trigger ${isOpen ? 'is-open' : ''} ${!displayText ? 'is-placeholder' : ''}`}
        onClick={() => !disabled && setIsOpen((prev) => !prev)}
        aria-haspopup="dialog"
        aria-expanded={isOpen}
      >
        <span className="lead-dtp-trigger-text">
          {displayText || placeholder}
        </span>
        <Calendar size={15} strokeWidth={1.85} className="lead-dtp-trigger-icon" />
      </button>

      {isOpen && createPortal(
        <div
          ref={popoverRef}
          className={`lead-dtp-popover ${coords.placeAbove ? 'is-above' : ''}`}
          style={{
            top: `${coords.top}px`,
            left: `${coords.left}px`,
            width: `${coords.width}px`
          }}
          onMouseDown={(e) => e.stopPropagation()}
        >
          <div className="lead-dtp-grid-body">
            {/* Calendar Pane */}
            <div className="lead-dtp-cal-pane">
              <div className="lead-dtp-cal-head">
                <span className="lead-dtp-month-label">
                  {MONTHS[viewMonth]} {viewYear}
                </span>
                <div className="lead-dtp-nav-group">
                  <button
                    type="button"
                    className="lead-dtp-nav-btn"
                    onClick={handlePrevMonth}
                    aria-label="Previous month"
                  >
                    <ChevronLeft size={14} strokeWidth={2} />
                  </button>
                  <button
                    type="button"
                    className="lead-dtp-nav-btn"
                    onClick={handleNextMonth}
                    aria-label="Next month"
                  >
                    <ChevronRight size={14} strokeWidth={2} />
                  </button>
                </div>
              </div>

              <div className="lead-dtp-weekdays">
                {WEEKDAYS.map((wd) => (
                  <span key={wd} className="lead-dtp-weekday">{wd}</span>
                ))}
              </div>

              <div className="lead-dtp-days">
                {calendarCells.map((cell) =>
                  cell.type === 'blank' ? (
                    <span key={cell.key} className="lead-dtp-day-blank" />
                  ) : (
                    <button
                      key={cell.key}
                      type="button"
                      disabled={cell.isPast}
                      className={`lead-dtp-day ${cell.isToday ? 'is-today' : ''} ${cell.isSelected ? 'is-selected' : ''}`}
                      onClick={() => handleSelectDay(cell.isoDate)}
                    >
                      {cell.day}
                    </button>
                  )
                )}
              </div>
            </div>

            {/* Time Slots Pane */}
            <div className="lead-dtp-time-pane">
              <div className="lead-dtp-time-head">
                <Clock size={12} strokeWidth={2} />
                <span>Time</span>
              </div>
              <div className="lead-dtp-time-list" ref={timeListRef}>
                {TIME_SLOTS.map((slot) => {
                  const isSelected = timePart === slot.value;
                  return (
                    <button
                      key={slot.value}
                      type="button"
                      data-time={slot.value}
                      data-selected={isSelected ? 'true' : 'false'}
                      className={`lead-dtp-time-slot ${isSelected ? 'is-selected' : ''}`}
                      onClick={() => handleSelectTime(slot.value)}
                    >
                      {slot.label}
                    </button>
                  );
                })}
              </div>
            </div>
          </div>

          <div className="lead-dtp-foot">
            <span className="lead-dtp-foot-preview">
              {displayText || 'Pick date & time'}
            </span>
            <button
              type="button"
              className="lead-dtp-done-btn"
              onClick={() => setIsOpen(false)}
            >
              Done
            </button>
          </div>
        </div>,
        document.body
      )}
    </div>
  );
}
