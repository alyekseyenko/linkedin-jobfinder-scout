import React, { useMemo } from 'react';
import {
  dedupeOverlappingHardSkills,
  formatEdu,
  formatPeriod,
  normalizePdfText as cleanCopy,
  projectLinkToShow,
  resolveAtsDisplayLines,
  resolveContactLinks,
  toRichSegments,
  type AtsPdfCv
} from '../lib/ats-pdf-export';

function ExternalLink({ href, children }: { href: string; children: React.ReactNode }) {
  const isMail = href.startsWith('mailto:');
  return (
    <a
      href={href}
      className="text-sky-800 underline underline-offset-2"
      target={isMail ? undefined : '_blank'}
      rel={isMail ? undefined : 'noreferrer'}
    >
      {children}
    </a>
  );
}

function Linkify({ text }: { text: string }) {
  const segments = toRichSegments(text);
  if (!segments.length) return null;
  return (
    <>
      {segments.map((seg, i) =>
        seg.href ? (
          <ExternalLink key={i} href={seg.href}>
            {seg.text}
          </ExternalLink>
        ) : (
          <span key={i}>{seg.text}</span>
        )
      )}
    </>
  );
}

function SectionHeading({ children }: { children: React.ReactNode }) {
  return (
    <h3 className="text-[11px] font-bold uppercase tracking-wide text-slate-900 border-b border-slate-300 pb-1 mb-3 mt-1">
      {children}
    </h3>
  );
}

export type AtsCvDocumentProps = {
  cv: AtsPdfCv;
  id?: string;
  className?: string;
};

export function AtsCvDocument({ cv, id, className = '' }: AtsCvDocumentProps) {
  const pi = cv.personal_info || {};
  const { titleLine } = resolveAtsDisplayLines(cv);
  const skills = useMemo(
    () => dedupeOverlappingHardSkills((cv.hard_skills || []).map(cleanCopy).filter(Boolean), 16),
    [cv.hard_skills]
  );

  const contactText = [pi.location, pi.phone].filter(Boolean).map((v) => cleanCopy(v as string));
  const email = pi.email ? cleanCopy(pi.email) : '';
  const profileLinks = resolveContactLinks(pi);

  return (
    <article
      id={id}
      className={`mx-auto w-full max-w-[210mm] bg-white text-slate-800 text-[11px] leading-[1.5] px-[18mm] py-[14mm] ${className}`}
      aria-label="ATS resume"
    >
      <header className="border-b-2 border-slate-900 pb-3 mb-5">
        <h1 className="text-[22px] font-bold text-slate-900 leading-tight tracking-tight">
          {cleanCopy(pi.name || 'Candidate')}
        </h1>
        {titleLine && <p className="text-[13px] text-slate-800 mt-1.5 font-semibold">{titleLine}</p>}
        <p className="text-[10px] text-slate-500 mt-2">
          {[
            ...contactText.map((t) => <span key={t}>{t}</span>),
            ...(email
              ? [
                  <ExternalLink key="email" href={`mailto:${email}`}>
                    {email}
                  </ExternalLink>
                ]
              : []),
            ...profileLinks.map((link) => (
              <ExternalLink key={link.href} href={link.href}>
                {link.label}
              </ExternalLink>
            ))
          ].map((node, i) => (
            <React.Fragment key={i}>
              {i > 0 ? ' | ' : ''}
              {node}
            </React.Fragment>
          ))}
        </p>
      </header>

      {cv.summary && (
        <section className="mb-5">
          <SectionHeading>Professional summary</SectionHeading>
          <p className="text-slate-800 text-[11px] leading-[1.55] text-left">
            <Linkify text={cv.summary} />
          </p>
        </section>
      )}

      {cv.experience && cv.experience.length > 0 && (
        <section className="mb-5">
          <SectionHeading>Professional experience</SectionHeading>
          <div className="space-y-4">
            {cv.experience.map((exp, i) => {
              const progression = exp.role_timeline || [];
              const showGrowth = progression.length > 1;
              return (
              <div key={i}>
                <div className="flex flex-row justify-between gap-4 items-baseline">
                  <p className="font-bold text-[12px] text-slate-900 min-w-0">
                    {cleanCopy(showGrowth ? exp.company : exp.role)}
                  </p>
                  <p className="text-[10px] text-slate-500 shrink-0 whitespace-nowrap">
                    {formatPeriod(exp.period)}
                  </p>
                </div>
                {showGrowth ? (
                  <div className="mt-1.5 space-y-0.5">
                    <p className="text-[10px] font-semibold uppercase tracking-wide text-slate-500">
                      Career progression
                    </p>
                    {progression.map((step, k) => (
                      <p key={k} className="text-[11px] text-slate-800 leading-snug">
                        <span className="text-slate-500 inline-block min-w-[9.5rem]">{formatPeriod(step.period)}</span>
                        {cleanCopy(step.role)}
                      </p>
                    ))}
                  </div>
                ) : (
                  <p className="text-[10px] text-slate-600 font-semibold mt-0.5">{cleanCopy(exp.company)}</p>
                )}
                <ul className="mt-2 space-y-1.5 pl-4 list-disc marker:text-slate-400 text-left">
                  {(exp.bullets || []).map((b, j) => (
                    <li key={j} className="text-[11px] leading-[1.5] text-slate-800">
                      <Linkify text={b} />
                    </li>
                  ))}
                </ul>
              </div>
              );
            })}
          </div>
        </section>
      )}

      {skills.length > 0 && (
        <section className="mb-5">
          <SectionHeading>Technical skills</SectionHeading>
          <p className="text-[10px] text-slate-700 leading-[1.55] text-left">{skills.join(', ')}</p>
        </section>
      )}

      {cv.selected_projects && cv.selected_projects.length > 0 && (
        <section className="mb-5">
          <SectionHeading>Selected projects</SectionHeading>
          <ul className="space-y-2.5 text-left">
            {cv.selected_projects.map((p, i) => {
              const link = projectLinkToShow(p);
              const hasTech = Boolean(p.tech && p.tech.length > 0);
              return (
                <li key={i}>
                  <div className="flex flex-row justify-between gap-4 items-baseline">
                    <p className="font-bold text-[11px] text-slate-900 min-w-0">{cleanCopy(p.name)}</p>
                    {p.period && (
                      <p className="text-[10px] text-slate-500 shrink-0 whitespace-nowrap">
                        {formatPeriod(p.period)}
                      </p>
                    )}
                  </div>
                  {p.impact && (
                    <p className="text-[11px] text-slate-800 mt-0.5 leading-[1.5]">
                      <Linkify text={p.impact} />
                    </p>
                  )}
                  {(hasTech || link) && (
                    <p className="text-[10px] text-slate-600 mt-0.5 leading-snug">
                      {hasTech && <>Tech: {p.tech!.map(cleanCopy).join(', ')}</>}
                      {hasTech && link ? ' | ' : ''}
                      {link && <ExternalLink href={link.href}>{link.label}</ExternalLink>}
                    </p>
                  )}
                </li>
              );
            })}
          </ul>
        </section>
      )}

      {((cv.education && cv.education.length > 0) ||
        (cv.certifications && cv.certifications.length > 0) ||
        (cv.languages && cv.languages.length > 0)) && (
        <section>
          <SectionHeading>Education and certifications</SectionHeading>
          <ul className="list-disc pl-4 space-y-1 text-[10px] text-slate-800 marker:text-slate-400 text-left">
            {(cv.education || []).map((edu, i) => (
              <li key={`e-${i}`}>{formatEdu(edu)}</li>
            ))}
            {(cv.certifications || []).map((c, i) => (
              <li key={`c-${i}`}>{cleanCopy(c)}</li>
            ))}
          </ul>
          {cv.languages && cv.languages.length > 0 && (
            <p className="text-[10px] text-slate-600 mt-2 text-left">
              <span className="font-semibold text-slate-700">Languages:</span>{' '}
              {cv.languages.map(cleanCopy).join(', ')}
            </p>
          )}
        </section>
      )}
    </article>
  );
}
