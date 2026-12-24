import Footer from '@/components/Footer';
import TransportBookingForm from '@/components/TransportBookingForm';
import styles from '@/components/TransportBookingForm.module.css';

export const metadata = {
  title: '소형이사·화물 운송 예약 | Anma World',
  description: '소형이사, 가구·가전, 일반 화물의 운송 견적과 일정을 신청하세요.',
};

export default function TransportPage() {
  return (
    <main className={styles.page}>
      <section className={styles.hero} aria-labelledby="transport-title">
        <div className={styles.heroInner}>
          <div>
            <h1 id="transport-title">소형이사·화물 운송 예약</h1>
            <p>원룸 이삿짐, 가구·가전, 일반 화물의 견적과 일정을 신청하세요.</p>
          </div>
        </div>
      </section>

      <TransportBookingForm />
      <Footer />
    </main>
  );
}
