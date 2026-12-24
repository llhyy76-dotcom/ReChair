import styles from './HeroV072.module.css';

const tracks = [
  {
    key: 'chair',
    href: '#service-menu',
    title: '안마의자',
    detail: '중고 거래, 이전설치, 출장 A/S',
    action: '서비스 보기',
    image: '/rechair-chair-balanced.png',
  },
  {
    key: 'freight',
    href: '/transport',
    title: '소형화물',
    detail: '원룸이사, 가구·가전, 일반 화물',
    action: '운송 예약',
    image: '/anma-small-freight.webp',
  },
];

const chairServices = [
  { key: 'buy', label: '중고 구매', detail: '중고·리퍼 제품 구매 상담', icon: '🛒' },
  { key: 'sell', label: '중고 판매', detail: '보유 제품 매입 문의', icon: '🏷️' },
  { key: 'move', label: '이전 설치', detail: '분해·운반·재설치 상담', icon: '🚚' },
  { key: 'dispose', label: '폐기수거', detail: '사용하지 않는 제품 수거', icon: '♻️' },
  { key: 'repair', label: '출장 수리', detail: '고장 증상과 방문 일정 상담', icon: '🔧' },
  { key: 'parts', label: '부품 구매', detail: '모델별 부품과 호환 여부 문의', icon: '⚙️' },
];

export default function Hero() {
  return (
    <>
      <section className={styles.hero} aria-labelledby="home-service-title">
        <div className={styles.shell}>
          <h1 id="home-service-title">어떤 서비스가 필요하세요?</h1>
          <div className={styles.tracks}>
            {tracks.map((track) => (
              <a
                key={track.key}
                className={styles.track + (track.key === 'freight' ? ' ' + styles.freight : '')}
                href={track.href}
                aria-labelledby={track.key + '-title ' + track.key + '-action'}
                aria-describedby={track.key + '-detail'}
              >
                <div className={styles.trackCopy}>
                  <h2 id={track.key + '-title'}>{track.title}</h2>
                  <p id={track.key + '-detail'}>{track.detail}</p>
                  <span id={track.key + '-action'} className={styles.trackAction}>
                    {track.action} <span aria-hidden="true">→</span>
                  </span>
                </div>
                <img className={styles.trackImage} src={track.image} alt="" />
              </a>
            ))}
          </div>
        </div>
      </section>

      <section className={styles.chairServices} id="service-menu" aria-labelledby="chair-services-title" tabIndex={-1}>
        <div className={styles.shell}>
          <h2 id="chair-services-title">안마의자 서비스</h2>
          <div className={styles.chairGrid}>
            {chairServices.map((service) => (
              <a className={styles.chairLink} href={'/consult?service=' + service.key} key={service.key}>
                <span className={styles.chairIcon} aria-hidden="true">{service.icon}</span>
                <strong>{service.label}</strong>
                <small>{service.detail}</small>
              </a>
            ))}
          </div>
          <div className={styles.chairActions}>
            <a href="/consult">무료 견적 신청</a>
            <a href="#products">판매상품 보기</a>
            <a href="/rental">안마의자 렌탈</a>
          </div>
        </div>
      </section>
    </>
  );
}
