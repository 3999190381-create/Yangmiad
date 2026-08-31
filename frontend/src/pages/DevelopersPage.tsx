import { parse } from "yaml";
import developersYaml from "../config/developers.yaml?raw";

type DeveloperKind = "author" | "advisor" | "member";

type Developer = {
  name: string;
  contact: string;
  kind: DeveloperKind;
  image?: string;
  position?: string;
  className?: string;
};

type DeveloperSection = {
  id: string;
  title: string;
  people: Developer[];
};

type DeveloperConfig = {
  imagePath: string;
  institution: string;
  footer: string;
  sections: DeveloperSection[];
};

const config = parse(developersYaml) as DeveloperConfig;

function imageUrl(imagePath: string, imageName: string | undefined): string | undefined {
  if (!imageName) return undefined;
  if (/^(?:https?:|data:|blob:|\/)/.test(imageName)) return imageName;

  const base = import.meta.env.BASE_URL.endsWith("/")
    ? import.meta.env.BASE_URL
    : `${import.meta.env.BASE_URL}/`;
  const folder = imagePath.replace(/^\/+|\/+$/g, "");
  return `${base}${folder ? `${folder}/` : ""}${imageName}`;
}

function displayLabel(developer: Developer): string {
  if (developer.kind === "member") return developer.className?.trim() || "班级待补充";
  return (
    developer.position?.trim() ||
    (developer.kind === "advisor" ? "指导老师" : "主要职务待补充")
  );
}

function DeveloperCard({ developer }: { developer: Developer }) {
  const src = imageUrl(config.imagePath, developer.image);

  return (
    <article className="developer-card">
      <div className="developer-portrait">
        {src ? (
          <img src={src} alt={`${developer.name}的照片`} loading="lazy" />
        ) : (
          <div className="developer-portrait-placeholder" aria-hidden>
            {developer.name.slice(-2)}
          </div>
        )}
      </div>
      <div className="developer-details">
        <h3>{developer.name}</h3>
        <p>{displayLabel(developer)}</p>
        {developer.contact.trim() ? (
          <span className="developer-contact">{developer.contact}</span>
        ) : null}
        <span className="developer-watermark" aria-hidden>
          TUFE
        </span>
      </div>
    </article>
  );
}

function DeveloperGroup({ section }: { section: DeveloperSection }) {
  const groupClass =
    section.id === "members" ? "developer-group-members" : "developer-group-primary";

  return (
    <section className={`developer-group ${groupClass}`}>
      <h2 className="developer-group-title">{section.title}</h2>
      <div className="developer-group-cards">
        {section.people.map((developer) => (
          <DeveloperCard developer={developer} key={`${section.id}-${developer.name}`} />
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
        <p>{config.institution}</p>
        <i aria-hidden />
      </header>

      <div className="developer-groups">
        {config.sections.map((section) => (
          <DeveloperGroup section={section} key={section.id} />
        ))}
      </div>

      <p className="developers-footer">{config.footer}</p>
    </section>
  );
}
