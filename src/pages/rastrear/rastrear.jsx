import { useEffect, useState, useRef, useCallback } from "react";
import { useParams, Link } from "react-router-dom";
import api from "../../services/api.js";
import "./rastrear.css";

const LEAFLET_CSS = "https://unpkg.com/leaflet@1.9.4/dist/leaflet.css";
const LEAFLET_JS = "https://unpkg.com/leaflet@1.9.4/dist/leaflet.js";

function carregarLeaflet() {
  return new Promise((resolve, reject) => {
    if (window.L) {
      resolve(window.L);
      return;
    }
    if (!document.querySelector(`link[href="${LEAFLET_CSS}"]`)) {
      const link = document.createElement("link");
      link.rel = "stylesheet";
      link.href = LEAFLET_CSS;
      document.head.appendChild(link);
    }
    const existente = document.querySelector(`script[src="${LEAFLET_JS}"]`);
    if (existente) {
      existente.addEventListener("load", () => resolve(window.L));
      existente.addEventListener("error", reject);
      return;
    }
    const script = document.createElement("script");
    script.src = LEAFLET_JS;
    script.async = true;
    script.onload = () => resolve(window.L);
    script.onerror = reject;
    document.body.appendChild(script);
  });
}

function calcularDistanciaKm(lat1, lon1, lat2, lon2) {
  const R = 6371;
  const dLat = ((lat2 - lat1) * Math.PI) / 180;
  const dLon = ((lon2 - lon1) * Math.PI) / 180;
  const a =
    Math.sin(dLat / 2) * Math.sin(dLat / 2) +
    Math.cos((lat1 * Math.PI) / 180) *
      Math.cos((lat2 * Math.PI) / 180) *
      Math.sin(dLon / 2) *
      Math.sin(dLon / 2);
  const c = 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
  return R * c;
}

function formatarDistancia(km) {
  if (km == null || isNaN(km)) return null;
  if (km < 1) {
    const metros = Math.max(50, Math.round((km * 1000) / 10) * 10);
    return `${metros} m`;
  }
  return `${km.toFixed(1).replace(".", ",")} km`;
}

function estimarMinutos(km) {
  if (km == null || isNaN(km)) return null;
  // Velocidade média urbana de moto (~28 km/h) + 1 min de margem
  const mins = Math.max(1, Math.round((km / 28) * 60) + 1);
  return mins;
}

function Rastrear() {
  const { id_pedido } = useParams();
  const [dados, setDados] = useState(null);
  const [carregando, setCarregando] = useState(true);
  const [erro, setErro] = useState("");
  const [mapaPronto, setMapaPronto] = useState(false);

  const mapContainerRef = useRef(null);
  const mapRef = useRef(null);
  const motoMarkerRef = useRef(null);
  const casaMarkerRef = useRef(null);
  const linhaRotaRef = useRef(null);
  const ajustouZoomInicialRef = useRef(false);

  const buscarRastreio = useCallback(async () => {
    try {
      const { data } = await api.get(`/pedidos/publico/${id_pedido}/rastrear`);
      setDados(data);
      setErro("");
    } catch (err) {
      console.error("Erro ao consultar rastreamento:", err);
      setErro("Não foi possível carregar o rastreamento agora.");
    } finally {
      setCarregando(false);
    }
  }, [id_pedido]);

  // Polling a cada 5 segundos enquanto o pedido não estiver expirado
  useEffect(() => {
    buscarRastreio();
    if (dados?.expirado) return undefined;
    const timer = setInterval(buscarRastreio, 5000);
    return () => clearInterval(timer);
  }, [buscarRastreio, dados?.expirado]);

  // Inicializa o mapa Leaflet
  useEffect(() => {
    if (!dados || dados.expirado || !mapContainerRef.current) return;

    let cancelado = false;
    carregarLeaflet()
      .then((L) => {
        if (cancelado || !mapContainerRef.current || mapRef.current) return;

        const latInicial =
          Number(dados.motoboy_lat) ||
          Number(dados.destino_lat) ||
          Number(dados.cliente_lat) ||
          -23.8204;
        const lngInicial =
          Number(dados.motoboy_lng) ||
          Number(dados.destino_lng) ||
          Number(dados.cliente_lng) ||
          -47.7118;

        const map = L.map(mapContainerRef.current, {
          zoomControl: false,
        }).setView([latInicial, lngInicial], 15);

        const ESRI = "https://server.arcgisonline.com/ArcGIS/rest/services";
        // maxNativeZoom: acima disso o Leaflet amplia o bloco em vez de pedir
        // uma imagem que a Esri pode não ter em cidades menores
        const opcoesEsri = { maxZoom: 19, maxNativeZoom: 17 };

        const satelite = L.layerGroup([
          L.tileLayer(`${ESRI}/World_Imagery/MapServer/tile/{z}/{y}/{x}`, {
            ...opcoesEsri,
            attribution: "Imagens &copy; Esri",
          }),
          // Nomes das ruas
          L.tileLayer(`${ESRI}/Reference/World_Transportation/MapServer/tile/{z}/{y}/{x}`, opcoesEsri),
          // Nomes de cidades e bairros
          L.tileLayer(`${ESRI}/Reference/World_Boundaries_and_Places/MapServer/tile/{z}/{y}/{x}`, opcoesEsri),
        ]);

        const ruas = L.tileLayer("https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png", {
          attribution: "&copy; OpenStreetMap",
          maxZoom: 19,
        });

        satelite.addTo(map);

        L.control.zoom({ position: "topright" }).addTo(map);
        L.control
          .layers({ "Satélite": satelite, "Mapa de Ruas": ruas }, null, { position: "topright" })
          .addTo(map);

        mapRef.current = map;

        // Recalcula o tamanho do mapa (evita blocos cinzas em iframe/celular)
        setTimeout(() => {
          if (mapRef.current === map) map.invalidateSize();
        }, 200);
        setMapaPronto(true);
      })
      .catch((e) => {
        console.error("Falha ao carregar mapa:", e);
      });

    return () => {
      cancelado = true;
    };
  }, [dados]);

  // Limpa o mapa ao desmontar ou quando expirar
  useEffect(() => {
    if (dados?.expirado && mapRef.current) {
      mapRef.current.remove();
      mapRef.current = null;
      motoMarkerRef.current = null;
      casaMarkerRef.current = null;
      linhaRotaRef.current = null;
      setMapaPronto(false);
    }
  }, [dados?.expirado]);

  // Atualiza os pinos da motinha e do destino no mapa
  useEffect(() => {
    if (!mapaPronto || !mapRef.current || !window.L || !dados || dados.expirado) return;

    const L = window.L;
    const map = mapRef.current;

    const motoLat = Number(dados.motoboy_lat);
    const motoLng = Number(dados.motoboy_lng);
    const destLat = Number(dados.destino_lat ?? dados.cliente_lat);
    const destLng = Number(dados.destino_lng ?? dados.cliente_lng);

    const temMoto = !isNaN(motoLat) && !isNaN(motoLng) && motoLat !== 0 && motoLng !== 0;
    const temDest = !isNaN(destLat) && !isNaN(destLng) && destLat !== 0 && destLng !== 0;

    const pontos = [];

    if (temMoto) {
      const motoIcon = L.divIcon({
        className: "rastrear-pin-moto",
        html: `<div class="pin-moto-bolha"><span class="pin-moto-pulso"></span><span class="pin-moto-emoji">🏍️</span></div>`,
        iconSize: [48, 48],
        iconAnchor: [24, 24],
      });

      if (!motoMarkerRef.current) {
        motoMarkerRef.current = L.marker([motoLat, motoLng], { icon: motoIcon }).addTo(map);
      } else {
        motoMarkerRef.current.setLatLng([motoLat, motoLng]);
      }
      pontos.push([motoLat, motoLng]);
    }

    if (temDest) {
      const casaIcon = L.divIcon({
        className: "rastrear-pin-casa",
        html: `<div class="pin-casa-bolha">🏠</div>`,
        iconSize: [40, 40],
        iconAnchor: [20, 20],
      });

      if (!casaMarkerRef.current) {
        casaMarkerRef.current = L.marker([destLat, destLng], { icon: casaIcon }).addTo(map);
      } else {
        casaMarkerRef.current.setLatLng([destLat, destLng]);
      }
      pontos.push([destLat, destLng]);
    }

    if (temMoto && temDest) {
      if (!linhaRotaRef.current) {
        linhaRotaRef.current = L.polyline(
          [
            [motoLat, motoLng],
            [destLat, destLng],
          ],
          { color: "#E84F3D", weight: 4, dashArray: "8, 8", opacity: 0.85 }
        ).addTo(map);
      } else {
        linhaRotaRef.current.setLatLngs([
          [motoLat, motoLng],
          [destLat, destLng],
        ]);
      }
    }

    if (!ajustouZoomInicialRef.current && pontos.length > 0) {
      if (pontos.length === 2) {
        map.fitBounds(pontos, { padding: [60, 60], maxZoom: 16 });
      } else {
        map.setView(pontos[0], 16);
      }
      ajustouZoomInicialRef.current = true;
    }
  }, [mapaPronto, dados]);

  if (carregando) {
    return (
      <div className="rastrear-estado-tela">
        <div className="rastrear-spinner"></div>
        <p>Localizando seu pedido...</p>
      </div>
    );
  }

  if (erro && !dados) {
    return (
      <div className="rastrear-estado-tela">
        <div className="rastrear-icone-estado">⚠️</div>
        <h2>Ops!</h2>
        <p>{erro}</p>
        <button type="button" className="rastrear-btn" onClick={buscarRastreio}>
          Tentar novamente
        </button>
      </div>
    );
  }

  // Tela encerrada quando o pedido foi finalizado ('F') ou cancelado ('C')
  if (dados?.expirado) {
    const cancelado = dados.status === "C";
    return (
      <div className="rastrear-estado-tela">
        <div className="rastrear-icone-estado">{cancelado ? "❌" : "✅"}</div>
        <h2>{cancelado ? "Pedido cancelado" : "Entrega concluída!"}</h2>
        <p>
          {cancelado
            ? "Este pedido foi cancelado e o rastreamento foi encerrado."
            : "Seu pedido já foi entregue e o rastreamento ao vivo foi encerrado com segurança."}
        </p>
        {dados.slug && (
          <Link to={`/cardapio_digital/${dados.slug}`} className="rastrear-btn">
            Voltar ao cardápio
          </Link>
        )}
      </div>
    );
  }

  const motoLat = Number(dados?.motoboy_lat);
  const motoLng = Number(dados?.motoboy_lng);
  const destLat = Number(dados?.destino_lat ?? dados?.cliente_lat);
  const destLng = Number(dados?.destino_lng ?? dados?.cliente_lng);

  const temMoto = !isNaN(motoLat) && !isNaN(motoLng) && motoLat !== 0 && motoLng !== 0;
  const temDest = !isNaN(destLat) && !isNaN(destLng) && destLat !== 0 && destLng !== 0;

  const distanciaKm = temMoto && temDest ? calcularDistanciaKm(motoLat, motoLng, destLat, destLng) : null;
  const distanciaTexto = formatarDistancia(distanciaKm);
  const minutosEstimados = estimarMinutos(distanciaKm);

  const statusTitulo =
    dados?.status === "E"
      ? "Seu pedido saiu para entrega!"
      : dados?.status === "P"
      ? "Seu pedido está sendo preparado"
      : "Acompanhando seu pedido";

  return (
    <div className="rastrear-container">
      <div className="rastrear-topo">
        <span className="rastrear-pedido-badge">Pedido #{id_pedido}</span>
        {dados?.estabelecimento && (
          <span className="rastrear-loja-nome">{dados.estabelecimento}</span>
        )}
      </div>

      <div className="rastrear-mapa-wrapper">
        <div ref={mapContainerRef} className="rastrear-mapa" />
        {!temMoto && (
          <div className="rastrear-aviso-gps">
            Aguardando o sinal de GPS do entregador...
          </div>
        )}
      </div>
      <div className="rastrear-sheet">
        <div className="rastrear-sheet-handle" />

        {dados?.outra_entrega_na_frente && (
          <div className="rastrear-fila-aviso">
            🛵 O entregador está finalizando uma entrega próxima antes da sua.
          </div>
        )}

        <div className="rastrear-status-linha">
          <div>
            <h2 className="rastrear-titulo">{statusTitulo}</h2>
            <p className="rastrear-subtitulo">
              {dados?.motoboy_nome
                ? `Entregador: ${dados.motoboy_nome}`
                : "Entregador a caminho"}
            </p>
          </div>

          {minutosEstimados !== null && (
            <div className="rastrear-eta-box">
              <strong>{minutosEstimados} min</strong>
              <span>{distanciaTexto}</span>
            </div>
          )}
        </div>

        {!temDest && (
          <div className="rastrear-dica-localizacao">
            Quer ver o tempo exato até sua porta?{" "}
            <Link to={`/localizacao/${id_pedido}`}>
              Enviar minha localização 📍
            </Link>
          </div>
        )}
      </div>
    </div>
  );
}

export default Rastrear;