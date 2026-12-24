'use client';

import { useRef } from 'react';
import ReChairLogo from './ReChairLogo';
import styles from './HeaderV072.module.css';

const navigation = [
  { href: '/#service-menu', label: '안마의자' },
  { href: '/transport', label: '소형화물' },
  { href: '/#products', label: '중고상품' },
  { href: '/rental', label: '렌탈' },
  { href: '/admin', label: '관리자' },
];

export default function Header() {
  const mobileMenu = useRef<HTMLDetailsElement>(null);

  return (
    <header className={'site-header rc-final-header ' + styles.headerFix}>
      <div className={'header-inner rc-final-header-inner ' + styles.innerFix}>
        <a href="/" className={'brand rc-final-brand ' + styles.brandFix} aria-label="Anma World 홈">
          <ReChairLogo />
        </a>

        <nav className={'desktop-nav rc-final-nav ' + styles.navFix} aria-label="주요 메뉴">
          {navigation.map((item) => <a href={item.href} key={item.href}>{item.label}</a>)}
        </nav>

        <a className={'header-cta rc-final-header-cta ' + styles.ctaFix} href="/consult">
          안마의자 상담
        </a>

        <details className={styles.mobileMenu} ref={mobileMenu}>
          <summary className={styles.menuToggle} aria-label="메뉴">
            <span /><span /><span />
          </summary>
          <nav className={styles.menuPanel} aria-label="모바일 주요 메뉴">
            {navigation.map((item) => (
              <a href={item.href} key={item.href} onClick={() => mobileMenu.current?.removeAttribute('open')}>
                {item.label}
              </a>
            ))}
          </nav>
        </details>
      </div>
    </header>
  );
}
