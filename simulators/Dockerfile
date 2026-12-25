# İki açık kaynak simülatör, iki ayrı servis olarak:
#   SME ModbusSim   https://github.com/smartedge-tech-dev/sme-modbus-sim   (MIT)
#   SNMP Simulator  https://github.com/lextudio/snmpsim                    (BSD)
#
# etingof/snmpsim deposu 2019'da kaldı. Aynı projeyi lextudio sürdürüyor, pip'teki snmpsim odur.

FROM python:3.13-alpine AS modbus
RUN pip install --no-cache-dir sme-modbus-sim==0.6.1
RUN adduser -D sim
USER sim
COPY modbus/config.yaml /home/sim/config.yaml
EXPOSE 5020 8081
CMD ["sme-modbus-sim", "-c", "/home/sim/config.yaml", "--host", "0.0.0.0", "--no-browser"]

FROM python:3.13-alpine AS snmp
# cryptography olmadan simülatör açılışta duruyor, kendi listesinde yazmıyor
RUN pip install --no-cache-dir snmpsim==1.3.0 cryptography==51.0.1
RUN adduser -D sim
USER sim
COPY snmp /data
EXPOSE 1161/udp
CMD ["snmpsim-command-responder", "--data-dir=/data", "--agent-udpv4-endpoint=0.0.0.0:1161"]
