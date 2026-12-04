import { randomUUID } from "node:crypto";
import { conflict } from "../lib/errors.js";

export class DomainIndustriesDAO {
  constructor(collection) {
    this.collection = collection;
  }

  async createIndexes() {
    await this.collection.createIndex({ nameKey: 1 }, { unique: true });
  }

  async list() {
    const sectors = await this.collection.find({}, { projection: { name: 1 } }).sort({ name: 1 }).toArray();
    return sectors.map(({ _id, name }) => ({ id: _id, name }));
  }

  get(id) {
    return this.collection.findOne({ _id: id });
  }

  async create({ name, nameKey, candidates }) {
    const id = randomUUID();
    try {
      await this.collection.insertOne({ _id: id, name, nameKey, candidates });
    } catch (error) {
      if (error.code === 11000) throw conflict("An industry with this name already exists.");
      throw error;
    }
    return { id, name };
  }
}
