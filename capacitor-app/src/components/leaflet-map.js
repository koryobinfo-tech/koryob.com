import L from "leaflet";
import "leaflet/dist/leaflet.css";
import { createDeliveryMap } from "../../../mobile-shared/delivery-map.js";

export const mountDeliveryMap = (host) => createDeliveryMap(L, host);
