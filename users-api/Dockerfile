FROM python:3.11-slim

WORKDIR /app

COPY requirements.txt .
RUN pip install --no-cache-dir -r requirements.txt

COPY . .

RUN mkdir -p /app/data

EXPOSE 8000

ENV DB_TYPE=sqlite
ENV DB_PATH=/app/data/users.db
ENV PORT=8000
ENV PYTHONUNBUFFERED=1

CMD ["python", "app.py"]
