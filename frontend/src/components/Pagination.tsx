type Props = {
  page: number;
  pageCount: number;
  onChange: (page: number) => void;
  label: string;
};

function pageNumbers(current: number, total: number): Array<number | "…"> {
  if (total <= 7) return Array.from({ length: total }, (_, i) => i + 1);
  if (current <= 4) return [1, 2, 3, 4, 5, "…", total];
  if (current >= total - 3) return [1, "…", total - 4, total - 3, total - 2, total - 1, total];
  return [1, "…", current - 1, current, current + 1, "…", total];
}

export function Pagination({ page, pageCount, onChange, label }: Props) {
  if (pageCount <= 1) return null;
  return (
    <nav className="user-pagination" aria-label={label}>
      <button type="button" className="page-nav-text" disabled={page <= 1} onClick={() => onChange(page - 1)}>
        ‹
      </button>
      {pageNumbers(page, pageCount).map((item, index) =>
        item === "…" ? (
          <span className="page-ellipsis" key={`ellipsis-${index}`}>…</span>
        ) : (
          <button
            type="button"
            className={item === page ? "page-number active" : "page-number"}
            aria-current={item === page ? "page" : undefined}
            onClick={() => onChange(item)}
            key={item}
          >
            {item}
          </button>
        ),
      )}
      <button type="button" className="page-nav-text" disabled={page >= pageCount} onClick={() => onChange(page + 1)}>
        ›
      </button>
    </nav>
  );
}
