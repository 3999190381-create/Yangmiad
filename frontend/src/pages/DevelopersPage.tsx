type Developer = {
  name: string;
  role: string;
  responsibilities: string[];
  imageUrl?: string;
  column?: 1 | 2 | 3;
};

const developers: Developer[] = [
  {
    name: "开发者 01",
    role: "产品与体验",
    responsibilities: ["产品规划", "交互体验"],
    column: 1,
  },
  {
    name: "开发者 02",
    role: "前端开发",
    responsibilities: ["界面实现", "可用性优化"],
    column: 2,
  },
  {
    name: "开发者 03",
    role: "后端开发",
    responsibilities: ["服务架构", "数据安全"],
    column: 3,
  },
];

function DeveloperPortrait({ developer }: { developer: Developer }) {
  if (developer.imageUrl) {
    return <img src={developer.imageUrl} alt={`${developer.name}的照片`} />;
  }

  return (
    <div className="developer-portrait-placeholder" aria-hidden>
      <span>{developer.name.slice(-2)}</span>
    </div>
  );
}

export function DevelopersPage() {
  return (
    <section className="developers-page" aria-label="开发者团队">
      <div className="developers-intro">
        <span>YANGMIND TEAM</span>
        <h2>一起构建更好的行为科学实验体验</h2>
      </div>

      <div className="developer-grid">
        {developers.map((developer) => (
          <article
            className="developer-card"
            key={developer.name}
            style={{ "--developer-column": developer.column } as React.CSSProperties}
          >
            <div className="developer-portrait">
              <DeveloperPortrait developer={developer} />
            </div>
            <div className="developer-details">
              <span className="developer-watermark" aria-hidden>
                TUFE
              </span>
              <div>
                <h3>{developer.name}</h3>
                <p>{developer.role}</p>
              </div>
              <ul aria-label="主要职责">
                {developer.responsibilities.map((responsibility) => (
                  <li key={responsibility}>{responsibility}</li>
                ))}
              </ul>
            </div>
          </article>
        ))}
      </div>
    </section>
  );
}
