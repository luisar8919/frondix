"use client";

import { useState } from "react";

// Mismo precio que la sección de Precios (S/ 50/mes, plan Mensual) -- si ese
// precio cambia, cambiarlo también acá.
const PRECIO_FRONDIX = 50;
// CTS (~8.33%) + vacaciones (~8.33%) + licencias médicas (~5%) sobre el
// sueldo bruto, si lo contratas en planilla -- un solo multiplicador en vez
// de desglosar cada beneficio por separado.
const MULTIPLICADOR_PLANILLA = 1.2166;

const soles = (n: number) => `S/ ${Math.round(n).toLocaleString("es-PE")}`;

export default function CalculadoraAhorro() {
  const [sueldo, setSueldo] = useState(1200);

  const costoReal = sueldo * MULTIPLICADOR_PLANILLA;
  const ahorroMensual = Math.max(0, costoReal - PRECIO_FRONDIX);
  const ahorroAnual = ahorroMensual * 12;
  const anchoFrondix = costoReal > 0 ? Math.max(4, (PRECIO_FRONDIX / costoReal) * 100) : 4;

  return (
    <div className="tarjeta tarjeta-elevada calculadora-ahorro">
      <label htmlFor="calc-sueldo" style={{ textAlign: "center" }}>
        ¿Cuánto le pagarías hoy a alguien para ordenar tu negocio al mes?
      </label>
      <div className="calculadora-input-fila">
        <span>S/</span>
        <input
          id="calc-sueldo"
          type="number"
          min={0}
          step={50}
          inputMode="numeric"
          value={sueldo}
          onChange={(e) => setSueldo(Math.max(0, Number(e.target.value) || 0))}
        />
      </div>
      <p className="suave pequeno">
        Si lo contratas en planilla, de ley también pagas CTS, vacaciones y licencias: {soles(costoReal - sueldo)} más al mes.
      </p>

      <div className="calculadora-barras">
        <div className="calculadora-barra-fila">
          <span className="calculadora-barra-etiqueta">Contratar personal</span>
          <div className="calculadora-barra-pista">
            <div className="calculadora-barra calculadora-barra-roja" style={{ width: "100%" }} />
          </div>
          <span className="calculadora-barra-valor" style={{ color: "var(--error)" }}>{soles(costoReal)}/mes</span>
        </div>
        <div className="calculadora-barra-fila">
          <span className="calculadora-barra-etiqueta">Frondix</span>
          <div className="calculadora-barra-pista">
            <div className="calculadora-barra calculadora-barra-verde" style={{ width: `${anchoFrondix}%` }} />
          </div>
          <span className="calculadora-barra-valor" style={{ color: "var(--verde-700)" }}>{soles(PRECIO_FRONDIX)}/mes</span>
        </div>
      </div>

      <div className="calculadora-resultado">
        <p className="suave pequeno" style={{ margin: 0 }}>Te ahorras</p>
        <p className="calculadora-resultado-monto">
          {soles(ahorroMensual)}<span className="suave"> /mes</span>
        </p>
        <p className="suave pequeno" style={{ margin: "4px 0 0" }}>{soles(ahorroAnual)} al año</p>
      </div>
    </div>
  );
}
