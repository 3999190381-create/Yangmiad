import zhouZemingImage from "../assets/zhou-zeming.png";

type Developer = {
  name: string;
  role: string;
  imageUrl?: string;
};

const projectAuthors: Developer[] = [
  { name: "陈涵杨", role: "项目总策划" },
  { name: "周泽铭", role: "全栈开发", imageUrl: zhouZemingImage },
];

const advisor: Developer = { name: "张程", role: "指导教师" };

const projectMembers: Developer[] = [
  { name: "徐格", role: "数据管理2402" },
  { name: "苏梓晴", role: "数据管理2402" },
];

function DeveloperCard({ developer }: { developer: Developer }) {
  return (
    <article className="developer-card">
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
        <h3>{developer.name}</h3>
        <p>{developer.role}</p>
        <span className="developer-watermark" aria-hidden>
          TUFE
        </span>
      </div>
    </article>
  );
}

function DeveloperGroup({
  className = "",
  title,
  developers,
}: {
  className?: string;
  title: string;
  developers: Developer[];
}) {
  return (
    <section className={`developer-group ${className}`.trim()}>
      <h2 className="developer-group-title">{title}</h2>
      <div className="developer-group-cards">
        {developers.map((developer) => (
          <DeveloperCard developer={developer} key={developer.name} />
        ))}
      </div>
    </section>
  );
}

export function DevelopersPage() {
  return (
    <section className="developers-page">
      <header className="developers-heading">
        <h1>开发者星球</h1>
        <i aria-hidden />
      </header>

      <div className="developer-primary-groups">
        <DeveloperGroup
          className="developer-group-authors"
          title="项目作者"
          developers={projectAuthors}
        />
        <DeveloperGroup
          className="developer-group-advisor"
          title="指导教师"
          developers={[advisor]}
        />
      </div>

      <DeveloperGroup
        className="developer-group-members"
        title="项目成员"
        developers={projectMembers}
      />
    </section>
  );
}
