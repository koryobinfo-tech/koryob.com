import { Capacitor, registerPlugin } from '@capacitor/core';

const DeliveryPoint = registerPlugin('DeliveryPoint');

// Местоположение запрашивается один раз по действию клиента.
export async function requestDeliveryPoint() {
  if (Capacitor.getPlatform() === 'android') return DeliveryPoint.capture();
  if (!navigator.geolocation) throw Error('GPS дар ин дастгоҳ дастрас нест.');
  const position = await new Promise((resolve, reject) => navigator.geolocation.getCurrentPosition(
    resolve,
    () => reject(Error('Ҷойгиршавӣ ёфт нашуд. Иҷозат ва GPS-и телефонро санҷед.')),
    { enableHighAccuracy: true, timeout: 20000, maximumAge: 5000 },
  ));
  const { latitude, longitude, accuracy } = position.coords;
  if (!Number.isFinite(accuracy) || accuracy < 0 || accuracy > 5000)
    throw Error('GPS ҳоло мавқеи дақиқ надод. Суроғаи фармоишро истифода баред.');
  return { latitude, longitude, accuracy };
}
