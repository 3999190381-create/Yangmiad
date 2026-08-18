import { useEffect, useMemo, useState } from "react";
import {
  getSiteContent,
  type SiteContent,
  type SitePage,
} from "../api/admin";

const SITE_PAGES: SitePage[] = [
  { page_key: "bfi", title: "BFI-44 人格问卷", subtitle: "完成当前问卷", status: "published", sort_order: 1 },
  { page_key: "games", title: "博弈 PK", subtitle: "选择一个实验", status: "published", sort_order: 2 },
  { page_key: "rank", title: "排行榜", subtitle: "查看实验排名", status: "published", sort_order: 3 },
  { page_key: "notices", title: "公告栏", subtitle: "查看最新消息", status: "published", sort_order: 4 },
];

export function useSitePages() {
  const pages = SITE_PAGES;

  const byKey = useMemo(() => {
    const map: Record<string, SitePage> = {};
    pages.forEach((p) => {
      map[p.page_key] = p;
    });
    return map;
  }, [pages]);

  return { pages, byKey, loading: false };
}

export function useSiteContent() {
  const [blocks, setBlocks] = useState<SiteContent[]>([]);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    let cancelled = false;
    getSiteContent()
      .then((rows) => {
        if (!cancelled) setBlocks(rows);
      })
      .catch(() => {
        if (!cancelled) setBlocks([]);
      })
      .finally(() => {
        if (!cancelled) setLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, []);

  const byKey = useMemo(() => {
    const map: Record<string, SiteContent> = {};
    blocks.forEach((b) => {
      map[b.block_key] = b;
    });
    return map;
  }, [blocks]);

  return { blocks, byKey, loading };
}
