type Developer = {
  name: string;
  role: string;
  responsibilities: string[];
  imageUrl?: string;
  column?: 1 | 2 | 3;
};

const developers: Developer[] = [
  { name: "开发者 01", role: "产品与体验", responsibilities: ["产品规划", "交互体验"], column: 1 },
  { name: "开发者 02", role: "前端开发", responsibilities: ["界面实现", "可用性优化"], column: 2 },
  { name: "开发者 03", role: "后端开发", responsibilities: ["服务架构", "数据安全"], column: 3 },
];

export function DevelopersPage() {
  return (
    <section className="developers-page">
      <header className="developers-heading">
        <h1>开发者星球</h1>
        <i aria-hidden />
      </header>

      <div className="developer-grid">
        {developers.map((developer) => (
          <article
            className="developer-card"
            key={developer.name}
            style={{ "--developer-column": developer.column } as React.CSSProperties}
          >
            <div className="developer-portrait">
              {developer.imageUrl ? (
                <img src={developer.imageUrl} alt={`${developer.name}的照片`} />
              ) : (
                <div className="developer-portrait-placeholder" aria-hidden>
                  {developer.name.slice(-2)}
                </div>
              )}
            </div>
            <div className="developer-details">
              <h2>{developer.name}</h2>
              <p>{developer.role}</p>
              <div className="developer-responsibilities">
                {developer.responsibilities.join(" / ")}
              </div>
              <span className="developer-watermark" aria-hidden>TUFE</span>
            </div>
          </article>
        ))}
      </div>
    </section>
  );
}
