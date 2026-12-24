import Footer from '@/components/Footer';
import TransportBookingForm from '@/components/TransportBookingForm';
import styles from '@/components/TransportBookingForm.module.css';

export const metadata = {
  title: '안마의자 간편 운송 예약 | Anma World',
  description: '안마의자 운송과 이전 설치의 견적 및 일정 상담을 신청하세요.',
};

export default function TransportPage() {
  return (
    <main className={styles.page}>
      <section className={styles.hero} aria-labelledby="transport-title">
        <div className={styles.heroInner}>
          <div>
            <h1 id="transport-title">안마의자 간편 운송 예약</h1>
            <p>운반부터 분해·재설치까지, 필요한 작업을 선택해 신청하세요.</p>
          </div>
          <img src="/rechair-chair-sharp.png" alt="" width="720" height="510" />
        </div>
      </section>

      <TransportBookingForm />
      <Footer />
    </main>
  );
}
