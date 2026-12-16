import { Pagination } from 'antd';
import { useLayoutEffect, useRef, useState } from 'react';

// Filtering stays global. Keep just one page of cards mounted and reveal cross-page selections.
export function usePagedList<T extends { id: string }>(items: T[], active: string | undefined, filters: string) {
  const size = 40;
  const ref = useRef<HTMLDivElement>(null);
  const [page, show] = useState(1);
  const current = Math.min(page, Math.max(1, Math.ceil(items.length / size)));
  const selected = items.findIndex((item) => item.id === active);
  useLayoutEffect(() => {
    show(Math.floor(Math.max(0, selected) / size) + 1);
  }, [active, filters, selected]);
  useLayoutEffect(() => {
    if (ref.current) ref.current.scrollTop = 0;
  }, [current, filters]);
  return {
    ref,
    items: items.slice((current - 1) * size, current * size),
    pager:
      items.length <= size ? null : (
        <div className="list-pagination">
          <Pagination
            simple
            size="small"
            current={current}
            pageSize={size}
            total={items.length}
            showSizeChanger={false}
            onChange={show}
          />
        </div>
      )
  };
}
