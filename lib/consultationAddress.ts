type PostcodeResult = {
  address?: string;
  roadAddress?: string;
  jibunAddress?: string;
};

type PostcodeWindow = Window & {
  daum?: {
    Postcode: new (options: { oncomplete: (data: PostcodeResult) => void }) => { open: () => void };
  };
};

const METROPOLITAN_PREFIXES = new Set([
  '서울특별시', '부산광역시', '대구광역시', '인천광역시',
  '광주광역시', '대전광역시', '울산광역시', '세종특별자치시',
]);

export function inferConsultationRegion(address: string) {
  const parts = address.trim().split(/\s+/).filter(Boolean);
  if (!parts.length) return '';

  if (METROPOLITAN_PREFIXES.has(parts[0])) {
    const city = parts[0].replace(/특별시|광역시|특별자치시/g, '');
    return [city, parts[1]].filter(Boolean).join(' ');
  }

  if (parts[0].endsWith('도')) {
    return [parts[1], parts[2] && /(?:구|군)$/.test(parts[2]) ? parts[2] : '']
      .filter(Boolean).join(' ');
  }

  return parts.slice(0, 2).join(' ');
}

export function openConsultationAddressSearch(
  onSelect: (address: string) => void,
  onError: () => void,
) {
  const postcodeWindow = window as PostcodeWindow;
  const launch = () => {
    if (!postcodeWindow.daum?.Postcode) {
      onError();
      return;
    }

    new postcodeWindow.daum.Postcode({
      oncomplete: (data) => {
        const address = data.roadAddress || data.jibunAddress || data.address || '';
        if (address) onSelect(address);
      },
    }).open();
  };

  if (postcodeWindow.daum?.Postcode) {
    launch();
    return;
  }

  const scriptId = 'daum-postcode-script';
  const existingScript = document.getElementById(scriptId);
  const script = existingScript || document.createElement('script');
  script.addEventListener('load', launch, { once: true });
  script.addEventListener('error', () => {
    script.remove();
    onError();
  }, { once: true });

  if (!existingScript && script instanceof HTMLScriptElement) {
    script.id = scriptId;
    script.src = 'https://t1.daumcdn.net/mapjsapi/bundle/postcode/prod/postcode.v2.js';
    document.head.appendChild(script);
  }
}
